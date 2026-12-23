### Feature: Development server respects host permissions

#### Setup
Use a disposable project and no CODEXUI_SANDBOX_MODE or CODEXUI_APPROVAL_POLICY overrides.

#### Steps and expected results
1. Start the dev server with npm run dev and inspect GET /codex-api/health.
   Expect workspace-write and on-request defaults, with danger-full-access selectable.
2. Restart with CODEXUI_SANDBOX_MODE=workspace-write and CODEXUI_APPROVAL_POLICY=on-request.
   Verify the maximum sandbox mode is workspace-write and the composer omits Full access.

#### Cleanup
Stop the test server and unset the test overrides.
