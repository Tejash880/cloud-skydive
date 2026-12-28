# Personal $0 activation

This deployment is for one person. The public Vercel page does not start an E2B desktop until **Start session** is clicked. Live backend calls require a personal access token whenever a provider key is configured.

## Before adding keys

1. Keep Render on the `free` plan and Vercel on Hobby. Do not enable paid upgrades.
2. In E2B, stay on Hobby and **do not add a payment method**. E2B's $100 credit is one-time; without a payment method the workspace is blocked after credits run out. Review the project's Limits and Usage pages before each extended session.
3. In Google AI Studio, use a project showing the **Free tier** for the chosen Gemini models. Do not link Cloud Billing or enable paid tier. Check the project's model quotas.
4. Generate a 64-character random hex personal access token. Put it only in Render as `PERSONAL_ACCESS_TOKEN`. Never put it in a GitHub file or a `NEXT_PUBLIC_` variable. Enter it in the browser when starting a session.
5. Do not set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` on this $0 deployment. The live API only permits `ptt_lean` (text control) and `gemini_live_1`.

## Build and deploy

1. Add `E2B_API_KEY` as a GitHub Actions repository secret. Run **Build personal E2B desktop template** from `main`. Confirm the workflow succeeds and the `personal-skydive-2vcpu-4gb` template appears in E2B.
2. Add `E2B_API_KEY`, `GOOGLE_API_KEY`, and `PERSONAL_ACCESS_TOKEN` to the Render service environment. Ensure `E2B_TEMPLATE=personal-skydive-2vcpu-4gb`. Redeploy the Render free service.
3. Keep `ORCHESTRATOR_INTERNAL_URL` and `NEXT_PUBLIC_ORCHESTRATOR_WS_URL` on Vercel pointed at the Render service. Deploy the verified frontend.

## Acceptance check

1. Open the public page while signed out. It must show **No live desktop connected** and must not create an E2B sandbox.
2. Without a token, `/api/session/start` must return `401`; with the wrong token it must also return `401`. The WebSocket must reject a wrong token.
3. Enter the personal token, select **Text control**, and click **Start session**. Confirm a real E2B noVNC desktop is visible. Do one benign navigation within the allowlist, then click **Pause** and confirm the E2B sandbox is paused.
4. Select **Gemini Live 1**, reconnect the session, and test the microphone. If WebRTC negotiation fails, turn the microphone off and use text control; do not claim voice activation succeeded.
5. Check E2B Usage and Google AI Studio Usage after the test. Keep the E2B workspace without a payment method for a hard stop at credit exhaustion.

The `MAX_ESTIMATED_SPEND_USD_PER_RUN` counter is an application estimate. It is **not** a vendor billing cap. E2B credit exhaustion and Google Free tier eligibility must be enforced in the vendor accounts.

Sources: [E2B billing and limits](https://docs.e2b.dev/billing), [Render free tier](https://render.com/docs/free), [Gemini Live Interactions](https://aistudio.google.com/docs/live-api/live-interactions), [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
