import { logger } from './logger.js';

/**
 * Sends via Twilio (SMS or WhatsApp).
 * Env: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER
 * Optional: TWILIO_CHANNEL=whatsapp — or set TWILIO_PHONE_NUMBER to whatsapp:+14155238886
 *
 * WhatsApp: From and To must both use whatsapp:+E164 or Twilio returns "same channel" error.
 */
function stripWhatsappPrefix(addr) {
  return String(addr || '')
    .trim()
    .replace(/^whatsapp:/i, '')
    .trim();
}

function resolveFromAndTo(fromEnv, toRaw) {
  let from = String(fromEnv || '').trim();
  let to = String(toRaw || '').trim();

  const useWhatsapp =
    process.env.TWILIO_CHANNEL === 'whatsapp' || /^whatsapp:/i.test(from);

  if (useWhatsapp) {
    const fromE164 = stripWhatsappPrefix(from);
    from = fromE164 ? `whatsapp:${fromE164}` : from;
    const toE164 = stripWhatsappPrefix(to);
    to = toE164 ? `whatsapp:${toE164}` : to;
  } else {
    from = stripWhatsappPrefix(from);
    to = stripWhatsappPrefix(to);
  }

  return { from, to };
}

export async function sendTwilioSms(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const rawFrom = process.env.TWILIO_PHONE_NUMBER;

  if (!sid || !token || !rawFrom) {
    logger.warn({
      step: 'twilio_skip_env',
      hasSid: !!sid,
      hasToken: !!token,
      hasFrom: !!rawFrom,
    }, 'Missing TWILIO_* env; skip send');
    return { skipped: true };
  }

  const { from } = resolveFromAndTo(rawFrom, to);
  logger.info({
    step: 'twilio_create',
    bodyLength: String(body || '').length,
    fromChannel: /^whatsapp:/i.test(from) ? 'whatsapp' : 'sms',
  }, 'Creating Twilio message');
  const twilio = (await import('twilio')).default;
  const client = twilio(sid, token);
  const msg = await client.messages.create({
    from,
    to,
    body,
  });
  logger.info({ step: 'twilio_sent', sid: msg.sid, status: msg.status }, 'Twilio message created');
  return { ok: true, sid: msg.sid };
}
