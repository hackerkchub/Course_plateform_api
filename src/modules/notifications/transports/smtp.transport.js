import net from 'node:net';
import tls from 'node:tls';
import { BRAND_CONFIG } from '../../../config/brand.js';

const CRLF_OR_NULL_RE = /[\r\n\0]/;
const MAILBOX_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/**
 * Validate a plain email mailbox for SMTP envelope / recipient usage.
 * Rejects control characters, angle brackets, commas, and malformed addresses.
 */
export function isValidMailbox(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254 || CRLF_OR_NULL_RE.test(trimmed)) {
    return false;
  }
  const [localPart] = trimmed.split('@');
  if (!localPart || localPart.length > 64) {
    return false;
  }
  return MAILBOX_RE.test(trimmed);
}

/**
 * Format an RFC 5322 display name safely when paired with a validated mailbox.
 */
function formatDisplayName(name) {
  const cleaned = String(name || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim();
  if (!cleaned) return '';

  // Strip enclosing quotes if already quoted, then escape backslashes/quotes if specials exist
  const unquoted =
    cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2
      ? cleaned.slice(1, -1).replace(/\\(["\\])/g, '$1')
      : cleaned;

  if (/[()<>@,;:\\".\[\]]/.test(unquoted)) {
    return `"${unquoted.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return unquoted;
}

/**
 * Separate SMTP envelope mailbox (`MAIL FROM:<email>`) from the RFC 5322 `From:` header.
 * Supports:
 * - "Display Name <user@example.com>"
 * - "Display Name" <user@example.com>
 * - <user@example.com>
 * - user@example.com
 */
export function parseSenderAddress(rawSender) {
  if (typeof rawSender !== 'string' || !rawSender.trim()) {
    throw new Error('Invalid SMTP sender configuration: sender address is empty');
  }

  if (CRLF_OR_NULL_RE.test(rawSender)) {
    throw new Error('Invalid SMTP sender configuration: control characters are not allowed');
  }

  const trimmed = rawSender.trim();
  const angleMatch = trimmed.match(/^(.*)<([^<>]+)>$/);

  if (angleMatch) {
    const rawDisplay = angleMatch[1].trim();
    const mailbox = angleMatch[2].trim();

    if (!isValidMailbox(mailbox)) {
      throw new Error('Invalid SMTP sender configuration: malformed sender mailbox address');
    }

    const safeDisplay = formatDisplayName(rawDisplay);
    return {
      envelopeEmail: mailbox,
      displayName: safeDisplay || null,
      headerFrom: safeDisplay ? `${safeDisplay} <${mailbox}>` : mailbox,
    };
  }

  if (!isValidMailbox(trimmed)) {
    throw new Error('Invalid SMTP sender configuration: malformed sender mailbox address');
  }

  return {
    envelopeEmail: trimmed,
    displayName: null,
    headerFrom: trimmed,
  };
}

/**
 * Extract and validate a clean mailbox for `RCPT TO:<email>`.
 */
export function extractEnvelopeEmail(rawAddress) {
  if (typeof rawAddress !== 'string' || !rawAddress.trim() || CRLF_OR_NULL_RE.test(rawAddress)) {
    throw new Error('Invalid recipient email address');
  }

  const trimmed = rawAddress.trim();
  const angleMatch = trimmed.match(/<([^<>]+)>$/);
  const candidate = angleMatch ? angleMatch[1].trim() : trimmed;

  if (!isValidMailbox(candidate)) {
    throw new Error('Invalid recipient email address');
  }

  return candidate;
}

/**
 * Sanitize header values to prevent CRLF injection.
 */
function sanitizeHeaderValue(value) {
  return String(value ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim();
}

/**
 * Apply RFC 5321 Section 4.5.2 dot-stuffing and CRLF normalization to an SMTP DATA payload,
 * returning the complete wire message ending with `<CRLF>.<CRLF>`.
 */
export function formatDotStuffedData(rawMessage) {
  const normalized = String(rawMessage ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  const stuffed = lines.map((line) => (line.startsWith('.') ? `.${line}` : line));
  return `${stuffed.join('\r\n')}\r\n.\r\n`;
}

/**
 * Stateful TCP-chunk and multiline SMTP response parser (RFC 5321 Section 4.2).
 * Buffers partial TCP chunks and groups `XYZ-` continuation lines until final `XYZ ` reply.
 */
export function createSmtpResponseParser(onReply, onParseError) {
  let buffer = '';
  let pendingCode = null;
  let pendingLines = [];

  function reset() {
    buffer = '';
    pendingCode = null;
    pendingLines = [];
  }

  function push(chunk) {
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');

    while (true) {
      const newlineIdx = buffer.indexOf('\n');
      if (newlineIdx === -1) break;

      const rawLine = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;

      if (!line) continue;

      const match = line.match(/^(\d{3})(?:([ -])(.*))?$/);
      if (!match) {
        if (onParseError) {
          onParseError(new Error(`Malformed SMTP server response line: ${line.slice(0, 120)}`));
        }
        reset();
        return;
      }

      const code = Number(match[1]);
      const separator = match[2] ?? ' ';
      const text = match[3] ?? '';

      if (pendingCode !== null && code !== pendingCode) {
        if (onParseError) {
          onParseError(
            new Error(`Mismatched multiline SMTP reply code (${pendingCode} vs ${code})`)
          );
        }
        reset();
        return;
      }

      pendingCode = code;
      pendingLines.push(text ? `${match[1]}${separator}${text}` : match[1]);

      // Final line has space separator (or bare 3-digit code)
      if (separator === ' ') {
        const completed = {
          code,
          lines: [...pendingLines],
          text: pendingLines.join('\n'),
        };
        pendingCode = null;
        pendingLines = [];
        onReply(completed);
      }
    }
  }

  return { push, reset };
}

/**
 * Clean built-in Node.js SMTP transport with RFC 5321 envelope separation,
 * multiline/chunked response parsing, dot-stuffing, and verified TLS.
 */
export async function sendEmail({ to, subject, html, text }, options = {}) {
  if (process.env.EMAIL_NOTIFICATIONS_ENABLED === 'false') {
    return {
      skipped: true,
      reason: 'Email notifications disabled by EMAIL_NOTIFICATIONS_ENABLED=false',
    };
  }

  const host = options.host || process.env.SMTP_HOST;
  const port =
    options.port !== undefined ? Number(options.port) : Number(process.env.SMTP_PORT) || 587;
  const user = options.user !== undefined ? options.user : process.env.SMTP_USER;
  const pass = options.pass !== undefined ? options.pass : process.env.SMTP_PASS;
  const rawFrom =
    options.from !== undefined
      ? options.from
      : process.env.NOTIFICATION_FROM_EMAIL ||
        process.env.SMTP_FROM ||
        'noreply@vidyarthiwala.live';
  const bypassMock = Boolean(options.bypassMock);

  // Explicit mock mode for tests and local mock testing
  if (!bypassMock && (process.env.NODE_ENV === 'test' || process.env.MOCK_NOTIFICATIONS === 'true')) {
    const mockId = `mock-mail-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    console.log(`[SMTP MOCK] To: ${to} | Subject: "${sanitizeHeaderValue(subject)}" | MockID: ${mockId}`);
    return { success: true, messageId: mockId, mock: true };
  }

  // Never pretend delivery succeeded when real credentials are missing outside test/mock mode
  if (!bypassMock && (!host || !user)) {
    return {
      skipped: true,
      reason: 'SMTP transport is not configured (missing SMTP_HOST or SMTP_USER)',
    };
  }

  if (!host) {
    throw new Error('SMTP host is not configured');
  }

  // Validate sender & recipient strictly BEFORE opening network connections
  const sender = parseSenderAddress(rawFrom);
  const envelopeRecipient = extractEnvelopeEmail(to);
  const safeRecipientHeader = sanitizeHeaderValue(to);
  const safeSubject = sanitizeHeaderValue(subject || `Notification from ${BRAND_CONFIG.name}`);
  const ehloHost =
    sanitizeHeaderValue(options.ehloHost || process.env.SMTP_EHLO_DOMAIN || 'localhost').replace(
      /[^a-zA-Z0-9.-]/g,
      ''
    ) || 'localhost';

  const rejectUnauthorized =
    options.rejectUnauthorized !== undefined
      ? Boolean(options.rejectUnauthorized)
      : process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false';

  const tlsConnector = options.tlsConnect || tls.connect;
  const useImplicitTls = options.secure !== undefined ? Boolean(options.secure) : port === 465;

  return new Promise((resolve, reject) => {
    let socket = null;
    let isTlsActive = useImplicitTls;
    let settled = false;
    let stage = 'GREETING';
    let generatedMessageId = null;

    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 15000;

    function cleanup() {
      if (socket && !socket.destroyed) {
        socket.destroy();
      }
    }

    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    }

    const timeout = setTimeout(() => {
      fail(new Error('SMTP connection timed out'));
    }, timeoutMs);
    if (typeof timeout.unref === 'function') {
      timeout.unref();
    }

    function writeRaw(payload) {
      if (settled || !socket || socket.destroyed) return;
      if (socket.writable !== false && typeof socket.write === 'function') {
        socket.write(payload);
      }
    }

    function sendCommand(cmd) {
      writeRaw(`${cmd}\r\n`);
    }

    function buildWireMessage() {
      const plainFallback =
        text || (html ? html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');
      const msgDomain = (sender.envelopeEmail.split('@')[1] || host || 'localhost').replace(
        /[^a-zA-Z0-9.-]/g,
        ''
      );
      generatedMessageId = `<${Date.now()}.${Math.random().toString(36).substring(2)}@${msgDomain}>`;

      const headers = [
        `From: ${sender.headerFrom}`,
        `To: ${safeRecipientHeader}`,
        `Subject: ${safeSubject}`,
        `Message-ID: ${generatedMessageId}`,
        'MIME-Version: 1.0',
      ];

      let rawMessage;
      if (html) {
        const boundary = `=_Part_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
        headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
        rawMessage = [
          ...headers,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: 8bit',
          '',
          plainFallback,
          '',
          `--${boundary}`,
          'Content-Type: text/html; charset=UTF-8',
          'Content-Transfer-Encoding: 8bit',
          '',
          html,
          '',
          `--${boundary}--`,
        ].join('\r\n');
      } else {
        headers.push('Content-Type: text/plain; charset=UTF-8');
        rawMessage = [...headers, '', plainFallback].join('\r\n');
      }

      return formatDotStuffedData(rawMessage);
    }

    function proceedToAuthOrMailFrom() {
      if (user) {
        stage = 'AUTH_INIT';
        sendCommand('AUTH LOGIN');
      } else {
        stage = 'MAIL_FROM';
        sendCommand(`MAIL FROM:<${sender.envelopeEmail}>`);
      }
    }

    function handleSmtpReply(reply) {
      if (settled) return;

      const { code, text: replyText } = reply;

      if (code >= 400) {
        return fail(new Error(`SMTP error ${code}: ${replyText.trim()}`));
      }

      switch (stage) {
        case 'GREETING':
          if (code !== 220) {
            return fail(new Error(`Unexpected SMTP greeting code ${code}: ${replyText.trim()}`));
          }
          stage = 'EHLO';
          sendCommand(`EHLO ${ehloHost}`);
          break;

        case 'EHLO': {
          if (code !== 250) {
            return fail(new Error(`Unexpected EHLO response code ${code}: ${replyText.trim()}`));
          }
          const needsStartTls =
            !isTlsActive &&
            (options.requireStartTls === true || port === 587 || /\bSTARTTLS\b/i.test(replyText)) &&
            port !== 25;
          if (!isTlsActive && (port === 587 || options.requireStartTls === true) && !/\bSTARTTLS\b/i.test(replyText)) {
            return fail(new Error('SMTP server does not advertise required STARTTLS capability'));
          }
          if (needsStartTls && (port === 587 || options.requireStartTls === true)) {
            stage = 'WAIT_STARTTLS';
            sendCommand('STARTTLS');
          } else {
            proceedToAuthOrMailFrom();
          }
          break;
        }

        case 'WAIT_STARTTLS': {
          if (code !== 220) {
            return fail(new Error(`STARTTLS rejected with code ${code}: ${replyText.trim()}`));
          }
          // Discard any pre-TLS pipelined bytes cleanly before upgrading to TLS
          const rawSocket = socket;
          parser.reset();
          detachSocketListeners(rawSocket);

          const onTlsConnected = () => {
            if (settled) return;
            isTlsActive = true;
            stage = 'EHLO_POST_TLS';
            sendCommand(`EHLO ${ehloHost}`);
          };

          const upgraded = tlsConnector(
            {
              socket: rawSocket,
              host,
              servername: host,
              rejectUnauthorized,
            },
            () => {
              if (socket === upgraded) {
                onTlsConnected();
              } else {
                queueMicrotask(onTlsConnected);
              }
            }
          );

          socket = upgraded;
          attachSocketListeners(socket);
          break;
        }

        case 'EHLO_POST_TLS':
          if (code !== 250) {
            return fail(new Error(`Unexpected post-STARTTLS EHLO code ${code}: ${replyText.trim()}`));
          }
          proceedToAuthOrMailFrom();
          break;

        case 'AUTH_INIT':
          if (code !== 334) {
            return fail(new Error(`Unexpected AUTH LOGIN challenge code ${code}: ${replyText.trim()}`));
          }
          stage = 'AUTH_USER';
          sendCommand(Buffer.from(String(user), 'utf8').toString('base64'));
          break;

        case 'AUTH_USER':
          if (code !== 334) {
            return fail(new Error(`Unexpected AUTH password prompt code ${code}: ${replyText.trim()}`));
          }
          stage = 'AUTH_PASS';
          sendCommand(Buffer.from(String(pass || ''), 'utf8').toString('base64'));
          break;

        case 'AUTH_PASS':
          if (code !== 235) {
            return fail(new Error(`SMTP authentication unexpected code ${code}: ${replyText.trim()}`));
          }
          stage = 'MAIL_FROM';
          sendCommand(`MAIL FROM:<${sender.envelopeEmail}>`);
          break;

        case 'MAIL_FROM':
          if (code !== 250) {
            return fail(new Error(`Unexpected MAIL FROM response code ${code}: ${replyText.trim()}`));
          }
          stage = 'RCPT_TO';
          sendCommand(`RCPT TO:<${envelopeRecipient}>`);
          break;

        case 'RCPT_TO':
          if (code !== 250 && code !== 251) {
            return fail(new Error(`Unexpected RCPT TO response code ${code}: ${replyText.trim()}`));
          }
          stage = 'DATA_CMD';
          sendCommand('DATA');
          break;

        case 'DATA_CMD':
          if (code !== 354) {
            return fail(new Error(`Unexpected DATA command response code ${code}: ${replyText.trim()}`));
          }
          stage = 'DATA_BODY';
          writeRaw(buildWireMessage());
          break;

        case 'DATA_BODY':
          if (code !== 250) {
            return fail(new Error(`Message body rejected with code ${code}: ${replyText.trim()}`));
          }
          stage = 'QUIT';
          sendCommand('QUIT');
          settled = true;
          clearTimeout(timeout);
          resolve({ success: true, messageId: generatedMessageId });
          // Allow remote server a moment to reply 221 Goodbye before closing
          setTimeout(cleanup, 100).unref?.();
          break;

        case 'QUIT':
          cleanup();
          break;
      }
    }

    const parser = createSmtpResponseParser(handleSmtpReply, fail);

    function onData(chunk) {
      parser.push(chunk);
    }

    function onError(err) {
      fail(err);
    }

    function onClose() {
      if (!settled && stage !== 'QUIT') {
        fail(new Error(`SMTP connection closed unexpectedly during stage ${stage}`));
      }
    }

    function attachSocketListeners(target) {
      if (!target) return;
      target.on('data', onData);
      target.on('error', onError);
      target.on('close', onClose);
      target.on('end', onClose);
    }

    function detachSocketListeners(target) {
      if (!target) return;
      target.removeListener('data', onData);
      target.removeListener('error', onError);
      target.removeListener('close', onClose);
      target.removeListener('end', onClose);
    }

    if (options.socket) {
      socket = options.socket;
      process.nextTick(() => {
        attachSocketListeners(socket);
        if (options.onConnect) {
          options.onConnect(socket);
        }
      });
    } else if (useImplicitTls) {
      socket = tlsConnector(
        {
          port,
          host,
          servername: host,
          rejectUnauthorized,
        },
        () => {}
      );
      attachSocketListeners(socket);
    } else {
      socket = net.connect(port, host, () => {});
      attachSocketListeners(socket);
    }
  });
}

export default {
  sendEmail,
  parseSenderAddress,
  extractEnvelopeEmail,
  isValidMailbox,
  formatDotStuffedData,
  createSmtpResponseParser,
};
