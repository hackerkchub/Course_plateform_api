import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { setMockPool, closePool } from '../src/config/db.js';
import { updateAdminDemoRequest } from '../src/modules/demo/demo.service.js';

function createMockConnection(overrides = {}) {
  const events = [];
  return {
    events,
    beginTransaction: async () => {
      events.push('beginTransaction');
      if (overrides.onBeginTransaction) await overrides.onBeginTransaction();
    },
    commit: async () => {
      events.push('commit');
      if (overrides.onCommit) await overrides.onCommit();
    },
    rollback: async () => {
      events.push('rollback');
      if (overrides.onRollback) await overrides.onRollback();
    },
    release: () => {
      events.push('release');
      if (overrides.onRelease) overrides.onRelease();
    },
    query: async (...args) => {
      events.push({ query: args[0], params: args[1] });
      if (overrides.onQuery) return overrides.onQuery(...args);
      return [[]];
    },
  };
}

describe('Phase 2.2: Transactional Audit Logging Tests', () => {
  before(() => {
    setMockPool({
      query: async () => [[]],
      getConnection: async () => createMockConnection(),
    });
  });

  after(async () => {
    setMockPool(null);
    await closePool();
  });

  // Scenario 1: Successful assignment-only update commits
  it('1. Successful assignment-only update commits', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 101,
      status: 'pending',
      assigned_to: null,
      course_id: 1,
      student_name: 'Rahul Sharma',
    };

    let updatedLeadData = null;
    const activityCalls = [];
    const auditCalls = [];

    const result = await updateAdminDemoRequest(
      101,
      { assigned_to: 42 },
      { id: 1, role: 'admin' },
      '192.168.1.1',
      {
        getConnection: async () => mockConn,
        findDemoRequestById: async (id, conn) => {
          assert.strictEqual(conn, mockConn);
          return currentLead;
        },
        updateDemoRequest: async (id, data, conn) => {
          assert.strictEqual(conn, mockConn);
          updatedLeadData = { ...currentLead, ...data };
          return updatedLeadData;
        },
        createActivityLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          activityCalls.push(payload);
          return 1;
        },
        recordAuditLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          auditCalls.push(payload);
          return 1;
        },
      }
    );

    assert.strictEqual(result.assigned_to, 42);
    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    assert.strictEqual(activityCalls.length, 1);
    assert.strictEqual(activityCalls[0].action, 'lead_assigned');
    assert.strictEqual(activityCalls[0].oldStatus, 'pending');
    assert.strictEqual(activityCalls[0].newStatus, 'pending');
    assert.ok(activityCalls[0].note.includes('Lead assigned to user #42 by admin'));
    assert.strictEqual(auditCalls.length, 1);
    assert.strictEqual(auditCalls[0].action, 'demo_request.update');
  });

  // Scenario 2: Successful status-only update commits
  it('2. Successful status-only update commits', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 102,
      status: 'pending',
      assigned_to: 7,
      course_id: 1,
      student_name: 'Pooja Verma',
    };

    const activityCalls = [];
    const auditCalls = [];

    const result = await updateAdminDemoRequest(
      102,
      { status: 'contacted' },
      { id: 7, role: 'counsellor' },
      '192.168.1.2',
      {
        getConnection: async () => mockConn,
        findDemoRequestById: async (id, conn) => {
          assert.strictEqual(conn, mockConn);
          return currentLead;
        },
        updateDemoRequest: async (id, data, conn) => {
          assert.strictEqual(conn, mockConn);
          return { ...currentLead, ...data };
        },
        createActivityLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          activityCalls.push(payload);
          return 2;
        },
        recordAuditLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          auditCalls.push(payload);
          return 2;
        },
      }
    );

    assert.strictEqual(result.status, 'contacted');
    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    assert.strictEqual(activityCalls.length, 1);
    assert.strictEqual(activityCalls[0].action, 'status_updated');
    assert.strictEqual(activityCalls[0].oldStatus, 'pending');
    assert.strictEqual(activityCalls[0].newStatus, 'contacted');
    assert.strictEqual(auditCalls.length, 1);
  });

  // Scenario 3: Combined assignment + status update commits both activity records
  it('3. Combined assignment + status update commits both activity records', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 103,
      status: 'pending',
      assigned_to: null,
      course_id: 1,
      student_name: 'Ankit Kumar',
    };

    const activityCalls = [];
    const auditCalls = [];

    const result = await updateAdminDemoRequest(
      103,
      { assigned_to: 15, status: 'contacted' },
      { id: 2, role: 'admin' },
      '192.168.1.3',
      {
        getConnection: async () => mockConn,
        findDemoRequestById: async (id, conn) => {
          assert.strictEqual(conn, mockConn);
          return currentLead;
        },
        updateDemoRequest: async (id, data, conn) => {
          assert.strictEqual(conn, mockConn);
          return { ...currentLead, ...data };
        },
        createActivityLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          activityCalls.push(payload);
          return activityCalls.length;
        },
        recordAuditLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          auditCalls.push(payload);
          return 1;
        },
      }
    );

    assert.strictEqual(result.assigned_to, 15);
    assert.strictEqual(result.status, 'contacted');
    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    assert.strictEqual(activityCalls.length, 2);

    // 1st activity: assignment
    assert.strictEqual(activityCalls[0].action, 'lead_assigned');
    assert.strictEqual(activityCalls[0].oldStatus, 'pending');
    assert.strictEqual(activityCalls[0].newStatus, 'pending');
    assert.ok(activityCalls[0].note.includes('Lead assigned to user #15 by admin'));

    // 2nd activity: status transition
    assert.strictEqual(activityCalls[1].action, 'status_updated');
    assert.strictEqual(activityCalls[1].oldStatus, 'pending');
    assert.strictEqual(activityCalls[1].newStatus, 'contacted');

    // Single staff snapshot
    assert.strictEqual(auditCalls.length, 1);
    assert.strictEqual(auditCalls[0].action, 'demo_request.update');
  });

  // Scenario 4: General update commits
  it('4. General update commits', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 104,
      status: 'pending',
      assigned_to: 7,
      admin_notes: 'Initial enquiry',
    };

    const activityCalls = [];
    const auditCalls = [];

    const result = await updateAdminDemoRequest(
      104,
      { admin_notes: 'Called candidate, requested weekend demo' },
      { id: 7, role: 'counsellor' },
      '192.168.1.4',
      {
        getConnection: async () => mockConn,
        findDemoRequestById: async (id, conn) => currentLead,
        updateDemoRequest: async (id, data, conn) => ({ ...currentLead, ...data }),
        createActivityLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          activityCalls.push(payload);
          return 1;
        },
        recordAuditLog: async (payload) => {
          assert.strictEqual(payload.connection, mockConn);
          auditCalls.push(payload);
          return 1;
        },
      }
    );

    assert.strictEqual(result.admin_notes, 'Called candidate, requested weekend demo');
    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    assert.strictEqual(activityCalls.length, 1);
    assert.strictEqual(activityCalls[0].action, 'updated');
    assert.strictEqual(auditCalls.length, 1);
  });

  // Scenario 5: No-op update does not create unnecessary activity
  it('5. No-op update does not create unnecessary activity', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 105,
      status: 'pending',
      assigned_to: 7,
      admin_notes: 'Same note',
    };

    const activityCalls = [];
    const auditCalls = [];

    const result = await updateAdminDemoRequest(
      105,
      { assigned_to: 7, status: 'pending', admin_notes: 'Same note' },
      { id: 7, role: 'counsellor' },
      '192.168.1.5',
      {
        getConnection: async () => mockConn,
        findDemoRequestById: async (id, conn) => currentLead,
        updateDemoRequest: async (id, data, conn) => currentLead,
        createActivityLog: async (payload) => {
          activityCalls.push(payload);
          return 1;
        },
        recordAuditLog: async (payload) => {
          auditCalls.push(payload);
          return 1;
        },
      }
    );

    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    assert.strictEqual(activityCalls.length, 0); // No spurious activity records
    assert.strictEqual(auditCalls.length, 1); // Staff audit snapshot still records attempt
  });

  // Scenario 6: Lead update failure causes rollback
  it('6. Lead update failure causes rollback', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 106,
      status: 'pending',
      assigned_to: null,
    };

    let activityCalled = false;
    let auditCalled = false;

    await assert.rejects(
      updateAdminDemoRequest(
        106,
        { assigned_to: 10 },
        { id: 1, role: 'admin' },
        '192.168.1.6',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async () => {
            throw new Error('Database disk error during lead update');
          },
          createActivityLog: async () => {
            activityCalled = true;
          },
          recordAuditLog: async () => {
            auditCalled = true;
          },
        }
      ),
      /Database disk error during lead update/
    );

    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    assert.strictEqual(activityCalled, false);
    assert.strictEqual(auditCalled, false);
  });

  // Scenario 7: First activity insertion failure causes rollback
  it('7. First activity insertion failure causes rollback', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 107,
      status: 'pending',
      assigned_to: null,
    };

    let auditCalled = false;

    await assert.rejects(
      updateAdminDemoRequest(
        107,
        { assigned_to: 10 },
        { id: 1, role: 'admin' },
        '192.168.1.7',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => {
            throw new Error('Deadlock on activity log table');
          },
          recordAuditLog: async () => {
            auditCalled = true;
          },
        }
      ),
      /Deadlock on activity log table/
    );

    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    assert.strictEqual(auditCalled, false);
  });

  // Scenario 8: Second activity insertion failure causes rollback
  it('8. Second activity insertion failure causes rollback in combined assignment + status', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 108,
      status: 'pending',
      assigned_to: null,
    };

    let callCount = 0;
    let auditCalled = false;

    await assert.rejects(
      updateAdminDemoRequest(
        108,
        { assigned_to: 10, status: 'contacted' },
        { id: 1, role: 'admin' },
        '192.168.1.8',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => {
            callCount++;
            if (callCount === 2) {
              throw new Error('Second activity insertion constraint violation');
            }
            return 1;
          },
          recordAuditLog: async () => {
            auditCalled = true;
          },
        }
      ),
      /Second activity insertion constraint violation/
    );

    assert.strictEqual(callCount, 2);
    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    assert.strictEqual(auditCalled, false);
  });

  // Scenario 9: Staff audit snapshot failure causes rollback
  it('9. Staff audit snapshot failure causes rollback', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 109,
      status: 'pending',
      assigned_to: null,
    };

    await assert.rejects(
      updateAdminDemoRequest(
        109,
        { assigned_to: 10 },
        { id: 1, role: 'admin' },
        '192.168.1.9',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => 1,
          recordAuditLog: async () => {
            throw new Error('Audit table constraint error');
          },
        }
      ),
      /Audit table constraint error/
    );

    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
  });

  // Scenario 10: Commit failure is handled safely
  it('10. Commit failure is handled safely with rollback and release', async () => {
    const mockConn = createMockConnection({
      onCommit: async () => {
        throw new Error('Commit failed: network timeout to DB cluster');
      },
    });
    const currentLead = {
      id: 110,
      status: 'pending',
      assigned_to: null,
    };

    await assert.rejects(
      updateAdminDemoRequest(
        110,
        { assigned_to: 10 },
        { id: 1, role: 'admin' },
        '192.168.1.10',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => 1,
          recordAuditLog: async () => 1,
        }
      ),
      /Commit failed: network timeout to DB cluster/
    );

    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'rollback', 'release']);
  });

  // Scenario 11: Connection is released after success
  it('11. Connection is released after success', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 111,
      status: 'pending',
      assigned_to: 5,
    };

    await updateAdminDemoRequest(
      111,
      { status: 'contacted' },
      { id: 5, role: 'counsellor' },
      '192.168.1.11',
      {
        getConnection: async () => mockConn,
        findDemoRequestById: async () => currentLead,
        updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
        createActivityLog: async () => 1,
        recordAuditLog: async () => 1,
      }
    );

    assert.strictEqual(mockConn.events[mockConn.events.length - 1], 'release');
  });

  // Scenario 12: Connection is released after failure
  it('12. Connection is released after failure', async () => {
    const mockConn = createMockConnection();
    const currentLead = {
      id: 112,
      status: 'pending',
      assigned_to: 5,
    };

    await assert.rejects(
      updateAdminDemoRequest(
        112,
        { status: 'contacted' },
        { id: 5, role: 'counsellor' },
        '192.168.1.12',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async () => {
            throw new Error('Fatal socket closed');
          },
          createActivityLog: async () => 1,
          recordAuditLog: async () => 1,
        }
      ),
      /Fatal socket closed/
    );

    assert.strictEqual(mockConn.events[mockConn.events.length - 1], 'release');
  });

  // Scenario 13: Authorization failure does not commit any changes
  it('13. Authorization failure does not commit any changes', async () => {
    const mockConn = createMockConnection();
    // Lead is assigned to counsellor 99, but counsellor 5 tries to modify it
    const currentLead = {
      id: 113,
      status: 'pending',
      assigned_to: 99,
    };

    let updateCalled = false;
    let activityCalled = false;

    await assert.rejects(
      updateAdminDemoRequest(
        113,
        { status: 'contacted' },
        { id: 5, role: 'counsellor' },
        '192.168.1.13',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async () => {
            updateCalled = true;
          },
          createActivityLog: async () => {
            activityCalled = true;
          },
          recordAuditLog: async () => 1,
        }
      ),
      (err) => {
        assert.strictEqual(err.statusCode, 403);
        assert.ok(err.message.includes('cannot manage a lead assigned to another counsellor'));
        return true;
      }
    );

    assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    assert.strictEqual(updateCalled, false);
    assert.strictEqual(activityCalled, false);
  });

  // Scenario 14: Existing ownership and status transition rules remain intact
  describe('14. Existing ownership and status transition rules validation', () => {
    it('14a. Counsellor can self-assign unassigned lead (commits)', async () => {
      const mockConn = createMockConnection();
      const currentLead = {
        id: 114,
        status: 'pending',
        assigned_to: null,
      };

      const result = await updateAdminDemoRequest(
        114,
        { assigned_to: 5 },
        { id: 5, role: 'counsellor' },
        '192.168.1.14',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => 1,
          recordAuditLog: async () => 1,
        }
      );

      assert.strictEqual(result.assigned_to, 5);
      assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    });

    it('14b. Counsellor cannot assign lead to another counsellor (403, rolls back, released)', async () => {
      const mockConn = createMockConnection();
      const currentLead = {
        id: 115,
        status: 'pending',
        assigned_to: null,
      };

      await assert.rejects(
        updateAdminDemoRequest(
          115,
          { assigned_to: 88 },
          { id: 5, role: 'counsellor' },
          '192.168.1.15',
          {
            getConnection: async () => mockConn,
            findDemoRequestById: async () => currentLead,
            updateDemoRequest: async () => 1,
            createActivityLog: async () => 1,
            recordAuditLog: async () => 1,
          }
        ),
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          assert.ok(err.message.includes('Counsellors cannot assign leads to other users'));
          return true;
        }
      );

      assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    });

    it('14c. Counsellor cannot revert status backward (403, rolls back, released)', async () => {
      const mockConn = createMockConnection();
      const currentLead = {
        id: 116,
        status: 'completed',
        assigned_to: 5,
      };

      await assert.rejects(
        updateAdminDemoRequest(
          116,
          { status: 'contacted' },
          { id: 5, role: 'counsellor' },
          '192.168.1.16',
          {
            getConnection: async () => mockConn,
            findDemoRequestById: async () => currentLead,
            updateDemoRequest: async () => 1,
            createActivityLog: async () => 1,
            recordAuditLog: async () => 1,
          }
        ),
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          assert.ok(err.message.includes('Only administrators can revert demo request status'));
          return true;
        }
      );

      assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    });

    it('14d. Admin CAN revert status backward (commits)', async () => {
      const mockConn = createMockConnection();
      const currentLead = {
        id: 117,
        status: 'completed',
        assigned_to: 5,
      };

      const result = await updateAdminDemoRequest(
        117,
        { status: 'contacted' },
        { id: 1, role: 'admin' },
        '192.168.1.17',
        {
          getConnection: async () => mockConn,
          findDemoRequestById: async () => currentLead,
          updateDemoRequest: async (id, data) => ({ ...currentLead, ...data }),
          createActivityLog: async () => 1,
          recordAuditLog: async () => 1,
        }
      );

      assert.strictEqual(result.status, 'contacted');
      assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'commit', 'release']);
    });

    it('14e. Status scheduled without scheduled_at throws 400 (rolls back, released)', async () => {
      const mockConn = createMockConnection();
      const currentLead = {
        id: 118,
        status: 'contacted',
        assigned_to: 5,
        scheduled_at: null,
      };

      await assert.rejects(
        updateAdminDemoRequest(
          118,
          { status: 'scheduled' },
          { id: 5, role: 'counsellor' },
          '192.168.1.18',
          {
            getConnection: async () => mockConn,
            findDemoRequestById: async () => currentLead,
            updateDemoRequest: async () => 1,
            createActivityLog: async () => 1,
            recordAuditLog: async () => 1,
          }
        ),
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.ok(err.message.includes('scheduled_at is required'));
          return true;
        }
      );

      assert.deepStrictEqual(mockConn.events, ['beginTransaction', 'rollback', 'release']);
    });
  });
});
