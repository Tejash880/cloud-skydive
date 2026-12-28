# Personal $0 activation

This deployment is for one person. The public Vercel page does not start an E2B desktop until **Start session** is clicked. Live backend calls require a personal access token whenever a provider key is configured.

## Before adding keys

1. Keep Render on the `free` plan and Vercel on Hobby. Do not enable paid upgrades.
2. In E2B, stay on Hobby and **do not add a payment method**. E2B's $100 credit is one-time; without a payment method the workspace is blocked after credits run out. Review the project's Limits and Usage pages before each extended session.
3. In Google AI Studio, use a project showing the **Free tier** for the chosen Gemini models. Do not link Cloud Billing or enable paid tier. Check the project's model quotas.
   The planner uses `gemini-3.5-flash-lite`; voice uses `gemini-live-1`. Both need Free-tier quota on this project. Do not substitute a paid-only model.
4. Generate a strong random URL-safe personal access token. Put it only in Render as `PERSONAL_ACCESS_TOKEN`. Never put it in a GitHub file or a `NEXT_PUBLIC_` variable. Enter it in the browser when starting a session.
5. Do not set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` on this $0 deployment. The live API only permits `ptt_lean` (text control) and `gemini_live_1`.

## Build and deploy

1. Use the E2B maintained desktop template in the existing project. This path needs no GitHub secrets. The optional custom template is experimental.
2. Add `E2B_API_KEY`, `GOOGLE_API_KEY`, and `PERSONAL_ACCESS_TOKEN` to the Render service environment. Ensure `E2B_TEMPLATE=desktop`. Keep `PROVIDER_ACTIVATION_VERIFIED=false` until E2B has no payment method and Google shows Free tier without Cloud Billing. Redeploy the Render free service.
3. Only after checking both billing dashboards, set `PROVIDER_ACTIVATION_VERIFIED=true` and redeploy. With the switch false, provider-backed sessions return `503` and no E2B desktop is provisioned.
4. Keep `ORCHESTRATOR_INTERNAL_URL` and `NEXT_PUBLIC_ORCHESTRATOR_WS_URL` on Vercel pointed at the Render service. Deploy the verified frontend.

The stock template uses password-protected noVNC on a browser-reachable sandbox. Loopback service exposure is disabled for this sandbox. Avoid running other public listeners. AI commands send the current screenshot to Gemini. A hidden tab requests pause, and a heartbeat pauses a session after 15 minutes. Session IDs are in memory and reset on Render restart.

## Acceptance check

1. Open the public page while signed out. It must show **No live desktop connected** and must not create an E2B sandbox.
2. Without a token, `/api/session/start` must return `401`; with the wrong token it must also return `401`. The WebSocket must reject a wrong token.
3. Enter the personal token, select **Text control**, and click **Start session**. Confirm a real E2B noVNC desktop is visible. Do one benign navigation within the allowlist, then click **Pause** and confirm the E2B sandbox is paused.
4. Select **Gemini Live 1**, reconnect the session, and test the microphone. If WebRTC negotiation fails, turn the microphone off and use text control; do not claim voice activation succeeded.
5. Check E2B Usage and Google AI Studio Usage after the test. Keep the E2B workspace without a payment method for a hard stop at credit exhaustion.

The `MAX_ESTIMATED_SPEND_USD_PER_RUN` counter is an application estimate. It is **not** a vendor billing cap. E2B credit exhaustion and Google Free tier eligibility must be enforced in the vendor accounts. The desktop planner handles one screenshot-grounded action per text command. Multi-step autonomous control and credential autofill have not been validated.

Sources: [E2B billing and limits](https://docs.e2b.dev/billing), [Render free tier](https://render.com/docs/free), [Gemini Flash-Lite pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [Gemini Live Interactions](https://aistudio.google.com/docs/live-api/live-interactions), [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
