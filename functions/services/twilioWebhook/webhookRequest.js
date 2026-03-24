/**
 * Twilio HTTP webhook: extract fields from Express req (form or JSON body).
 */

export function buildIncomingWebhookLogFields(req) {
  return {
    step: 'incoming',
    method: req.method,
    contentType: req.get('content-type'),
    bodyKeys: req.body && typeof req.body === 'object' ? Object.keys(req.body) : [],
    from: req.body?.From,
    bodyPreview:
      typeof req.body?.Body === 'string' ?
        req.body.Body.slice(0, 200) + (req.body.Body.length > 200 ? '…' : '') :
        req.body?.Body,
    message: req.body?.message,
  };
}

export function parseTwilioWebhookBody(body) {
  const b = body && typeof body === 'object' ? body : {};
  return {
    userId: b.From || 'default-user',
    userMessage: b.Body || b.message,
  };
}
