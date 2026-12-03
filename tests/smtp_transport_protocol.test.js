import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  sendEmail,
  parseSenderAddress,
  extractEnvelopeEmail,
  formatDotStuffedData,
  createSmtpResponseParser,
} from '../src/modules/notifications/transports/smtp.transport.js';
import { classifyAndSanitizeNotificationError } from '../src/modules/notifications/notification.errors.js';

class MockSmtpSocket extends EventEmitter {
  constructor(responder) {
    super();
    this.written = [];
    this.destroyed = false;
    this.writable = true;
    this.responder = responder;
  }

  write(data) {
    const str = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
    this.written.push(str);
    if (this.responder) {
      this.responder(str, this);
    }
    return true;
  }

  destroy() {
    this.destroyed = true;
    this.writable = false;
  }

  pushServerData(chunk) {
    this.emit('data', Buffer.from(chunk, 'utf8'));
  }
}

describe('SMTP Transport — Envelope Sender Separation, Parser & Protocol Safety', () => {
  describe('Sender & Recipient Address Parsing', () => {
    it('separates display-name From header from bare MAIL FROM envelope mailbox', () => {
      const parsed = parseSenderAddress('Softmaxs <softmaxs.solution@gmail.com>');
      assert.equal(parsed.envelopeEmail, 'softmaxs.solution@gmail.com');
      assert.equal(parsed.displayName, 'Softmaxs');
      assert.equal(parsed.headerFrom, 'Softmaxs <softmaxs.solution@gmail.com>');

      const quotedParsed = parseSenderAddress('"Softmaxs, Inc." <softmaxs.solution@gmail.com>');
      assert.equal(quotedParsed.envelopeEmail, 'softmaxs.solution@gmail.com');
      assert.equal(quotedParsed.headerFrom, '"Softmaxs, Inc." <softmaxs.solution@gmail.com>');

      const angleOnly = parseSenderAddress('<softmaxs.solution@gmail.com>');
      assert.equal(angleOnly.envelopeEmail, 'softmaxs.solution@gmail.com');
      assert.equal(angleOnly.headerFrom, 'softmaxs.solution@gmail.com');
    });

    it('accepts plain email sender symmetrically for envelope and From header', () => {
      const parsed = parseSenderAddress('softmaxs.solution@gmail.com');
      assert.equal(parsed.envelopeEmail, 'softmaxs.solution@gmail.com');
      assert.equal(parsed.displayName, null);
      assert.equal(parsed.headerFrom, 'softmaxs.solution@gmail.com');
    });

    it('rejects malformed or injected sender and recipient addresses before network I/O', () => {
      assert.throws(() => parseSenderAddress(''), /sender address is empty/i);
      assert.throws(() => parseSenderAddress('Softmaxs <bad-email>'), /malformed sender mailbox/i);
      assert.throws(() => parseSenderAddress('Softmaxs solution@gmail.com'), /malformed sender mailbox/i);
      assert.throws(
        () => parseSenderAddress('Softmaxs <a@b.com>\r\nBcc: attacker@evil.com'),
        /control characters/i
      );

      assert.equal(extractEnvelopeEmail('Learner <student@example.com>'), 'student@example.com');
      assert.throws(() => extractEnvelopeEmail('invalid-recipient'), /Invalid recipient/i);
      assert.throws(
        () => extractEnvelopeEmail('user@example.com\nRcpt: evil@example.com'),
        /Invalid recipient/i
      );
    });
  });

  describe('Multiline & Fragmented TCP SMTP Response Parser', () => {
    it('buffers fragmented TCP chunks and waits for final XYZ<space> line of multiline EHLO', () => {
      const replies = [];
      const errors = [];
      const parser = createSmtpResponseParser(
        (reply) => replies.push(reply),
        (err) => errors.push(err)
      );

      // Feed multiline 250- response fragmented across tiny arbitrary TCP chunks
      const wireFragments = [
        '250-smtp.gma',
        'il.com at your ',
        'service\r\n250-',
        'SIZE 35882577\r\n250-8BITM',
        'IME\r\n250-START',
        'TLS\r\n250 ',
        'SMTPUTF8\r\n',
      ];

      for (const frag of wireFragments.slice(0, -1)) {
        parser.push(frag);
        assert.equal(replies.length, 0, 'Must not emit reply before final line completes');
      }

      parser.push(wireFragments[wireFragments.length - 1]);
      assert.equal(errors.length, 0);
      assert.equal(replies.length, 1);
      assert.equal(replies[0].code, 250);
      assert.equal(replies[0].lines.length, 5);
      assert.match(replies[0].text, /STARTTLS/);
      assert.match(replies[0].text, /SMTPUTF8/);
    });
  });

  describe('DOT-Stuffing & DATA Wire Formatting', () => {
    it('applies RFC 5321 dot-stuffing on lines beginning with dots and terminates with CRLF.CRLF', () => {
      const payload = 'Line one\n.hidden line\n.\n..double\nEnd';
      const wire = formatDotStuffedData(payload);
      assert.ok(wire.includes('\r\n..hidden line\r\n..\r\n...double\r\n'));
      assert.ok(wire.endsWith('\r\n.\r\n'));
    });
  });

  describe('End-to-End Mocked SMTP Protocol State Machine', () => {
    it('completes full Gmail port 587 STARTTLS handshake with display-name From header and clean MAIL FROM', async () => {
      const tlsCalls = [];
      const allCommands = [];
      let authStep = 0;
      let tlsSocket = null;

      const handlePostTls = (cmd, sock) => {
        allCommands.push(cmd);
        if (cmd.startsWith('EHLO ')) {
          sock.pushServerData('250-smtp.gmail.com Hello\r\n250 AUTH LOGIN PLAIN\r\n');
        } else if (cmd === 'AUTH LOGIN\r\n') {
          authStep = 1;
          sock.pushServerData('334 VXNlcm5hbWU6\r\n');
        } else if (authStep === 1) {
          authStep = 2;
          sock.pushServerData('334 UGFzc3dvcmQ6\r\n');
        } else if (authStep === 2) {
          authStep = 3;
          sock.pushServerData('235 2.7.0 Accepted\r\n');
        } else if (cmd.startsWith('MAIL FROM:')) {
          sock.pushServerData('250 2.1.0 OK\r\n');
        } else if (cmd.startsWith('RCPT TO:')) {
          sock.pushServerData('250 2.1.5 OK\r\n');
        } else if (cmd === 'DATA\r\n') {
          sock.pushServerData('354 Go ahead\r\n');
        } else if (cmd.endsWith('\r\n.\r\n')) {
          sock.pushServerData('250 2.0.0 OK gmail-id-123\r\n');
        } else if (cmd === 'QUIT\r\n') {
          sock.pushServerData('221 2.0.0 closing connection\r\n');
        }
      };

      const rawSocket = new MockSmtpSocket((cmd, sock) => {
        allCommands.push(cmd);
        if (cmd.startsWith('EHLO ')) {
          // Fragment multiline EHLO across two chunks
          sock.pushServerData('250-smtp.gmail.com at your service\r\n250-SIZE 35882577\r\n');
          process.nextTick(() => sock.pushServerData('250-STARTTLS\r\n250 SMTPUTF8\r\n'));
        } else if (cmd === 'STARTTLS\r\n') {
          sock.pushServerData('220 2.0.0 Ready to start TLS\r\n');
        }
      });

      const result = await sendEmail(
        {
          to: 'student@example.com',
          subject: 'Welcome Course Access',
          html: '<p>Hello learner!</p>\n.dotline-inside-html',
          text: 'Hello learner!\n.dotline',
        },
        {
          bypassMock: true,
          host: 'smtp.gmail.com',
          port: 587,
          user: 'softmaxs.solution@gmail.com',
          pass: 'app-password-secret-value',
          from: 'Softmaxs <softmaxs.solution@gmail.com>',
          socket: rawSocket,
          onConnect: (sock) => {
            // Fragment even the initial 220 banner
            sock.pushServerData('220 smtp.gma');
            process.nextTick(() => sock.pushServerData('il.com ESMTP ready\r\n'));
          },
          tlsConnect: (tlsOpts, cb) => {
            tlsCalls.push(tlsOpts);
            tlsSocket = new MockSmtpSocket(handlePostTls);
            process.nextTick(cb);
            return tlsSocket;
          },
        }
      );

      assert.equal(result.success, true);
      assert.match(result.messageId, /@gmail\.com>$/);

      // TLS verification must enforce certificate & SNI checks by default
      assert.equal(tlsCalls.length, 1);
      assert.equal(tlsCalls[0].rejectUnauthorized, true);
      assert.equal(tlsCalls[0].servername, 'smtp.gmail.com');

      // Envelope MUST use bare mailbox, while DATA header preserves display name
      const mailFromCmd = allCommands.find((c) => c.startsWith('MAIL FROM:'));
      assert.equal(mailFromCmd, 'MAIL FROM:<softmaxs.solution@gmail.com>\r\n');

      const rcptToCmd = allCommands.find((c) => c.startsWith('RCPT TO:'));
      assert.equal(rcptToCmd, 'RCPT TO:<student@example.com>\r\n');

      const dataMsg = allCommands.find((c) => c.includes('From: Softmaxs <softmaxs.solution@gmail.com>'));
      assert.ok(dataMsg, 'Email DATA must preserve display-name From header');
      assert.ok(dataMsg.includes('\r\n..dotline\r\n'), 'Plain-text dot line must be dot-stuffed');
      assert.ok(dataMsg.includes('\r\n..dotline-inside-html\r\n'), 'HTML dot line must be dot-stuffed');
      assert.ok(dataMsg.endsWith('\r\n.\r\n'));
      assert.ok(allCommands.includes('QUIT\r\n'));
    });

    it('rejects AUTH 535 authentication failure cleanly without leaking password or base64 secret', async () => {
      const secretPass = 'super-secret-smtp-password';
      const base64Pass = Buffer.from(secretPass, 'utf8').toString('base64');
      let authStep = 0;

      const sock = new MockSmtpSocket((cmd, s) => {
        if (cmd.startsWith('EHLO ')) {
          s.pushServerData('250 AUTH LOGIN\r\n');
        } else if (cmd === 'AUTH LOGIN\r\n') {
          authStep = 1;
          s.pushServerData('334 VXNlcm5hbWU6\r\n');
        } else if (authStep === 1) {
          authStep = 2;
          s.pushServerData('334 UGFzc3dvcmQ6\r\n');
        } else if (authStep === 2) {
          s.pushServerData('535-5.7.8 Username and Password not accepted\r\n535 5.7.8 Bad credentials\r\n');
        }
      });

      await assert.rejects(
        () =>
          sendEmail(
            { to: 'student@example.com', subject: 'Auth Fail Test', text: 'Hi' },
            {
              bypassMock: true,
              secure: true,
              host: 'smtp.gmail.com',
              port: 465,
              user: 'softmaxs.solution@gmail.com',
              pass: secretPass,
              from: 'Softmaxs <softmaxs.solution@gmail.com>',
              socket: sock,
              onConnect: (s) => s.pushServerData('220 smtp.gmail.com ESMTP\r\n'),
            }
          ),
        (err) => {
          assert.match(err.message, /SMTP error 535/i);
          assert.ok(!err.message.includes(secretPass), 'Must never expose plaintext password');
          assert.ok(!err.message.includes(base64Pass), 'Must never expose base64 password');

          const classified = classifyAndSanitizeNotificationError(err.message, 'email');
          assert.equal(classified.category, 'auth_failure');
          assert.equal(classified.isPermanent, true);
          return true;
        }
      );
    });

    it('rejects SMTP error 555 and classifies it as permanent sender/config failure', () => {
      const classified = classifyAndSanitizeNotificationError(
        'SMTP error 555: 5.5.2 Syntax error, cannot decode response.',
        'email'
      );
      assert.equal(classified.category, 'unconfigured');
      assert.equal(classified.isPermanent, true);
      assert.match(classified.userMessage, /sender or server configuration is invalid/i);
    });

    it('aborts on port 587 if server omits STARTTLS before sending credentials', async () => {
      const sentCmds = [];
      const sock = new MockSmtpSocket((cmd, s) => {
        sentCmds.push(cmd);
        if (cmd.startsWith('EHLO ')) {
          s.pushServerData('250-insecure.relay.local\r\n250 AUTH LOGIN\r\n');
        }
      });

      await assert.rejects(
        () =>
          sendEmail(
            { to: 'student@example.com', subject: 'No STARTTLS', text: 'Hi' },
            {
              bypassMock: true,
              host: 'insecure.relay.local',
              port: 587,
              user: 'softmaxs.solution@gmail.com',
              pass: 'secret',
              from: 'softmaxs.solution@gmail.com',
              socket: sock,
              onConnect: (s) => s.pushServerData('220 insecure.relay.local\r\n'),
            }
          ),
        /does not advertise required STARTTLS/i
      );

      assert.ok(!sentCmds.includes('AUTH LOGIN\r\n'), 'Must not send AUTH without TLS on port 587');
    });

    it('rejects invalid sender before opening socket and uses mock fallback in test mode cleanly', async () => {
      const mockResult = await sendEmail({
        to: 'student@example.com',
        subject: 'Test Mode Notification',
        text: 'Hello',
      });
      assert.equal(mockResult.success, true);
      assert.equal(mockResult.mock, true);

      await assert.rejects(
        () =>
          sendEmail(
            { to: 'student@example.com', subject: 'Bad Sender', text: 'Hi' },
            {
              bypassMock: true,
              host: 'smtp.gmail.com',
              port: 465,
              user: 'softmaxs.solution@gmail.com',
              pass: 'secret',
              from: 'Softmaxs <not-valid>',
            }
          ),
        /Invalid SMTP sender configuration/i
      );
    });
  });
});
