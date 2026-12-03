import { describe, it } from 'node:test';
import assert from 'node:assert';
import { setMockPool } from '../src/config/db.js';
import { recordAuditLog, createAuditLog } from '../src/utils/auditLogger.js';
import { updateAdminDemoRequest } from '../src/modules/demo/demo.service.js';

function createMockConnection(options = {}) {
  const events = [];
  const queries = [];
  return {
    events,
    queries,
    beginTransaction: async () => {
      events.push('beginTransaction');
    },
    commit: async () => {
      events.push('commit');
    },
    rollback: async () => {
      events.push('rollback');
    },
    release: () => {
      events.push('release');
    },
    query: async (sql, params) => {
      queries.push({ sql, params });
      events.push({ query: sql });
      if (options.onQuery) {
        return options.onQuery(sql, params);
      }
      if (sql.includes('INSERT INTO audit_logs') && options.failAuditInsert) {
        throw new Error('Audit table constraint violation: disk quota exceeded');
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        return [{ insertId: 999 }];
      }
      return [[]];
    },
  };
}

describe('Phase 2.2.1: Audit Logger Error Propagation Cleanup Tests', () => {
  // 1. Transaction connection supplied + successful audit INSERT
  it('1. Transaction connection supplied + successful audit INSERT returns insertId', async () => {
    const mockConn = createMockConnection();
    const result = await recordAuditLog({
      actor_id: 1,
      action: 'demo_request.update',
      entity_type: 'demo_request',
      entity_id: 101,
      old_value: { status: 'pending' },
      new_value: { status: 'contacted' },
      ip_address: '127.0.0.1',
      connection: mockConn,
    });

    assert.strictEqual(result, 999);
    assert.strictEqual(mockConn.queries.length, 1);
    assert.ok(mockConn.queries[0].sql.includes('INSERT INTO audit_logs'));
    assert.strictEqual(mockConn.queries[0].params[0], 1);
    assert.strictEqual(mockConn.queries[0].params[1], 'demo_request.update');
  });

  // 2. Transaction connection supplied + audit INSERT failure propagates
  it('2. Transaction connection supplied + audit INSERT failure propagates error to caller', async () => {
    const mockConn = createMockConnection({ failAuditInsert: true });

    await assert.rejects(
      recordAuditLog({
        actor_id: 1,
        action: 'demo_request.update',
        entity_type: 'demo_request',
        entity_id: 101,
        old_value: { status: 'pending' },
        new_value: { status: 'contacted' },
        ip_address: '127.0.0.1',
        connection: mockConn,
      }),
      (err) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes('Audit table constraint violation: disk quota exceeded'));
        return true;
      }
    );
  });

  // 3. No transaction connection + existing error-handling behavior preserved
  it('3. No transaction connection + existing error-handling behavior preserved (returns null, no unhandled throw)', async () => {
    // When no connection is passed and db pool throws or is unreachable, error is logged and null is returned
    setMockPool({
      async query() {
        throw new Error('Simulated database pool unreachable');
      },
    });
    try {
      const result = await recordAuditLog({
        actor_id: 1,
        action: 'category.create',
        entity_type: 'category',
        entity_id: 5,
        old_value: null,
        new_value: { name: 'Programming' },
        ip_address: '127.0.0.1',
        connection: null,
      });

      assert.strictEqual(result, null);
    } finally {
      setMockPool(null);
    }
  });

  // 4. Audit INSERT failure triggers rollback in updateAdminDemoRequest() using actual production recordAuditLog
  it('4. Audit INSERT failure in actual recordAuditLog triggers transaction rollback in updateAdminDemoRequest()', async () => {
    const mockConn = createMockConnection({ failAuditInsert: true });
    const currentLead = {
      id: 201,
      status: 'pending',
      assigned_to: 5,
      student_name: 'Amit Patel',
    };

    let updateCalled = false;
    let activityLogCount = 0;

    await assert.rejects(
      updateAdminDemoRequest(
        201,
        { status: 'contacted' },
        { id: 5, role: 'counsellor' },
        '10.0.0.1',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data, conn) => {
            assert.strictEqual(conn, mockConn);
            updateCalled = true;
            return { ...currentLead, ...data };
          },
          createActivityLog: async (payload) => {
            assert.strictEqual(payload.connection, mockConn);
            activityLogCount++;
            return 1;
          },
          // Note: options.recordAuditLog is NOT overridden! Actual production recordAuditLog from auditLogger.js is used.
        }
      ),
      (err) => {
        assert.ok(err.message.includes('Audit table constraint violation: disk quota exceeded'));
        return true;
      }
    );

    assert.strictEqual(updateCalled, true);
    assert.strictEqual(activityLogCount, 1);
    // Verifies beginTransaction, query executions, rollback, and release
    assert.ok(mockConn.events.includes('beginTransaction'));
    assert.ok(mockConn.events.includes('rollback'));
    assert.ok(!mockConn.events.includes('commit'));
    assert.ok(mockConn.events.includes('release'));
  });

  // 5. Failed audit INSERT prevents commit
  it('5. Failed audit INSERT strictly prevents commit() from executing', async () => {
    const mockConn = createMockConnection({ failAuditInsert: true });
    const currentLead = {
      id: 202,
      status: 'pending',
      assigned_to: null,
      student_name: 'Priya Sharma',
    };

    await assert.rejects(
      updateAdminDemoRequest(
        202,
        { assigned_to: 10 },
        { id: 1, role: 'admin' },
        '10.0.0.2',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => 1,
          // Actual production recordAuditLog is used
        }
      ),
      /Audit table constraint violation: disk quota exceeded/
    );

    const hasCommit = mockConn.events.includes('commit');
    assert.strictEqual(hasCommit, false);
  });

  // 6. Lead update and activity entries are rolled back when audit insertion fails
  it('6. Lead update and activity entries are rolled back together when audit insertion fails', async () => {
    const mockConn = createMockConnection({ failAuditInsert: true });
    const currentLead = {
      id: 203,
      status: 'pending',
      assigned_to: null,
      student_name: 'Karan Singh',
    };

    let activityLogged = false;
    let leadUpdated = false;

    await assert.rejects(
      updateAdminDemoRequest(
        203,
        { assigned_to: 7, status: 'contacted' },
        { id: 1, role: 'admin' },
        '10.0.0.3',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data, conn) => {
            leadUpdated = true;
            return { ...currentLead, ...data };
          },
          createActivityLog: async (payload) => {
            activityLogged = true;
            return 1;
          },
          // Actual production recordAuditLog is used
        }
      ),
      /Audit table constraint violation: disk quota exceeded/
    );

    assert.strictEqual(leadUpdated, true);
    assert.strictEqual(activityLogged, true);
    // Even though lead update and activity log ran on the connection, rollback was triggered
    const rollbackIndex = mockConn.events.indexOf('rollback');
    const commitIndex = mockConn.events.indexOf('commit');
    assert.ok(rollbackIndex !== -1, 'rollback must be called');
    assert.strictEqual(commitIndex, -1, 'commit must never be called');
  });

  // 7. Connection is released after audit failure
  it('7. Connection is safely released in finally block after audit failure', async () => {
    const mockConn = createMockConnection({ failAuditInsert: true });
    const currentLead = {
      id: 204,
      status: 'pending',
      assigned_to: 3,
    };

    await assert.rejects(
      updateAdminDemoRequest(
        204,
        { status: 'contacted' },
        { id: 3, role: 'counsellor' },
        '10.0.0.4',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => 1,
        }
      ),
      /Audit table constraint violation: disk quota exceeded/
    );

    const lastEvent = mockConn.events[mockConn.events.length - 1];
    assert.strictEqual(lastEvent, 'release');
  });

  // 8. Existing non-transactional callers remain compatible (createAuditLog alias & default export)
  it('8. Existing non-transactional callers remain compatible across createAuditLog and default export', async () => {
    setMockPool({
      async query() {
        throw new Error('Simulated database pool unreachable');
      },
    });
    try {
      // Test both createAuditLog and default export
      const res1 = await createAuditLog({
        actor_id: 2,
        action: 'course.publish',
        entity_type: 'course',
        entity_id: 99,
        connection: null,
      });
      assert.strictEqual(res1, null);

      const auditModule = await import('../src/utils/auditLogger.js');
      const res2 = await auditModule.default.createAuditLog({
        actor_id: 2,
        action: 'course.delete',
        entity_type: 'course',
        entity_id: 99,
        connection: null,
      });
      assert.strictEqual(res2, null);

      const res3 = await auditModule.default.recordAuditLog({
        actor_id: 2,
        action: 'course.update',
        entity_type: 'course',
        entity_id: 99,
        connection: null,
      });
      assert.strictEqual(res3, null);
    } finally {
      setMockPool(null);
    }
  });
});
