import axios from 'axios';
import { logger } from '../../utils/logger.js';

/**
 * Kick off a browser automation agent (browser-use “cloud”) to fill reservation forms.
 * This function is intentionally thin: production can point BROWSER_USE_CLOUD_AGENT_URL
 * at your real agent service; otherwise we log and stop.
 *
 * @param {{ chromeData: Record<string, any>, reservationData: Record<string, any> }} input
 */
export async function handleChromeReservationJob({ chromeData, reservationData }) {
  const apiKey = process.env.BROWSER_USE_CLOUD_API_KEY || '';
  const baseUrl =
    process.env.BROWSER_USE_CLOUD_BASE_URL || 'https://api.browser-use.com/api/v2';

  // Optional fallback for tests: call your own endpoint.
  const legacyAgentUrl = process.env.BROWSER_USE_CLOUD_AGENT_URL || '';
  if (!apiKey && !legacyAgentUrl) {
    logger.info(
      {
        step: 'chrome_agent_skip_no_endpoint',
        tripAdvisorLocationId: chromeData?.tripAdvisorLocationId,
        reservationId: chromeData?.reservationId,
      },
      'Browser Use Cloud not configured (set BROWSER_USE_CLOUD_API_KEY) — skipping for now',
    );
    return { skipped: true };
  }

  const taskPrompt = [
    'You are an automated reservation agent.',
    `Provider hint: ${chromeData?.detectedProvider || 'unknown'}.`,
    'Open the reservation page and complete the reservation form.',
    'Fill these fields when present:',
    `- Email: ${reservationData?.email || ''}`,
    `- Party size / guests: ${reservationData?.partySize ?? ''}`,
    `- Date/time: ${reservationData?.reservationWhen || ''}`,
    'If multiple date/time options exist, choose the closest match to the requested reservationWhen.',
    'After submitting, stop. If the form cannot be completed, still stop and report what you could fill.',
  ].join('\n');

  if (legacyAgentUrl) {
    await axios.post(
      legacyAgentUrl,
      { chromeData, reservationData, taskPrompt },
      {
        timeout: 60_000,
        headers: { 'content-type': 'application/json' },
        validateStatus: () => true,
      },
    );

    logger.info(
      {
        step: 'chrome_agent_requested_legacy',
        tripAdvisorLocationId: chromeData?.tripAdvisorLocationId,
        reservationId: chromeData?.reservationId,
      },
      'Browser agent request sent to legacy endpoint',
    );

    return { skipped: false, legacy: true };
  }

  const createTaskUrl = `${baseUrl}/tasks`;
  try {
    const res = await axios.post(
      createTaskUrl,
      {
        task: taskPrompt,
        llm: 'browser-use-2.0',
        startUrl: chromeData?.sourceUrl || null,
        maxSteps: 120,
        metadata: {
          reservationId: String(chromeData?.reservationId || ''),
          tripAdvisorLocationId: String(chromeData?.tripAdvisorLocationId || ''),
          provider: String(chromeData?.detectedProvider || ''),
        },
        highlightElements: false,
        thinking: false,
        vision: 'auto',
      },
      {
        timeout: 60_000,
        headers: {
          'content-type': 'application/json',
          'X-Browser-Use-API-Key': apiKey,
        },
        validateStatus: () => true,
      },
    );
  
    if (res.status < 200 || res.status >= 300) {
      console.error('error', res);
      logger.error(
        {
          step: 'chrome_agent_create_failed',
          tripAdvisorLocationId: chromeData?.tripAdvisorLocationId,
          reservationId: chromeData?.reservationId,
          status: res.status,
          bodyPreview:
            typeof res.data === 'string' ? res.data.slice(0, 300) : null,
        },
        'Browser Use Cloud create-task failed',
      );
      return { skipped: false, failed: true, status: res.status, raw: res.data };
    }
  
    const taskId = res.data?.id;
    const sessionId = res.data?.sessionId;
  
    logger.info(
      {
        step: 'chrome_agent_requested',
        tripAdvisorLocationId: chromeData?.tripAdvisorLocationId,
        reservationId: chromeData?.reservationId,
        taskId,
        sessionId,
      },
      'Created Browser Use Cloud task',
    );
  
    return { skipped: false, taskId, sessionId };
  } catch (error) {
    console.error('error', error);
    logger.error(
      {
        step: 'chrome_agent_create_failed',
        tripAdvisorLocationId: chromeData?.tripAdvisorLocationId,
        reservationId: chromeData?.reservationId,
        status: res.status,
        bodyPreview:
          typeof res.data === 'string' ? res.data.slice(0, 300) : null,
      },
      'Browser Use Cloud create-task failed',
    );
    return { skipped: false, failed: true, status: res.status, raw: res.data };
  }
}

