### Feature: Choose permissions before sending

#### Setup
Use an isolated local project, a disposable Codex home and no host overrides.
Use a test provider or inspect turn/start through the test bridge.

#### Steps and expected results
1. In a new chat, find **Ask for approval** next to the composer controls.
   Verify workspaceWrite and on-request on the first turn.
2. Select **Full access**. Check the scope description, orange indicator and checkmark.
   No browser confirmation appears. Refresh this tab and verify that the choice remains.
   Send twice and check dangerFullAccess and never on both turns.
3. Switch back to **Ask for approval** in the same chat. Verify workspaceWrite and
   on-request again. Selecting **Read only** should use readOnly.
4. Change the selection while creating a chat and after queuing a message. Each message
   keeps the choice made when sending. Steering must leave the running turn unchanged.
5. Check Settings and the composer agree. A fresh independent tab uses the host default.
   Repeat in both themes and on narrow screens. Verify the menu stays on screen.
6. Restart with an explicit workspace-write or read-only ceiling. Verify unavailable
   modes disappear and requests exceeding the ceiling fail. With an explicit approval
   policy, verify the message about host rules and the policy received by the server.
7. Check the CLI version and command path in Settings after connecting.

#### Cleanup
Close the test tabs, stop the isolated host and discard only the disposable project.
