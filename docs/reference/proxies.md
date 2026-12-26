# Browser and model proxy

The agent reaches Chrome and the model only through the service. Both proxies listen on `127.0.0.1` and
refuse requests that come from a web page.

## Browser proxy

It stands in front of Playwright MCP, on port 8932.

- **Passwords are hidden.** Every password in the vault is replaced by `<secret>` in all the agent sees.
- **Human checks are left alone.** A CAPTCHA is never clicked, typed into or photographed. It is
  recognised by its words and, before a picture, in the page; one that shows neither is not recognised.
- **Uploads** come only from the staging folder, and only `http` and `https` pages are opened.
- **Send** is clicked only once the service allowed it.
- **Portal rules** ([limits](limits.md), [LinkedIn](applying.md#linkedin-easy-apply)) are judged on the page
  as it is at that moment. A click the proxy cannot judge on LinkedIn is refused.
- **Your tabs** are protected: the agent cannot close, leave or act in a tab that waits for you.
- **Long pages** are cut before the agent reads them. After each action it gets what changed.

A password that a page writes to its own console is not hidden from Playwright's log in
`runs/browser-output`.

## Model proxy

It stands in front of your model endpoint, on port 4100, and works with any OpenAI-compatible one. Claude
Code and Codex use their own accounts and do not go through it.

- **The key** is added by the proxy, so the agent never holds it.
- **An outage pauses the work** and never switches Autopilot off. The endpoint is checked after 30 seconds,
  then at growing intervals, at most 10 minutes apart.
- **Load** starts at 8 calls at once. It is halved when the endpoint is busy or slow, and grows back.
- **Several models** can be named. The first one the endpoint has is used; if it disappears, the next.
- **Pictures** go to a second list of models that can see. Without one, they are dropped and work goes on.

`otium check_health` shows whether the endpoint answers. The settings are in
[Model](settings.md#model).
