# The account mailbox

The pipeline reads one mailbox for three things:

- verification codes and links when the agent creates an account on a company portal
  (Workday, SuccessFactors and similar);
- the employer's confirmation mail, which records an application as submitted when the
  portal shows no confirmation page;
- replies (rejections and interview invitations), which update the tracker.

It only reads. It never sends, moves, deletes or marks mail. It opens a mail only when the
mail went to the account address, inside the time window, from the application system or
the employer, with one exception: when a portal shows no confirmation page, the pipeline
opens every mail to the account and reserve addresses from 30 minutes before the Submit click,
from any sender (a board sends its confirmation from its own mailer), and gives them to a model
that has no tools, which picks the confirmation. The ones that name the company or read as a
confirmation are listed last. The applying agent never sees any mail.

`otium init mail` sets up any of these, checks the sign-in and stores the
password in the Keychain; the steps below are the same by hand. Choose one of three
providers. The agent never learns which one you use.

| Provider | What you need | Account address |
| --- | --- | --- |
| IMAP (recommended) | Any mailbox with IMAP: Gmail, Outlook, Fastmail, iCloud, GMX and others | A plus address of your own, such as `you+jobs@gmail.com` |
| Mailflare | A domain routed to Mailflare, and a read-only MCP key | A dedicated address on that domain |
| None | Nothing | None: no portal accounts are made |

## IMAP

1. Pick the account address. A plus address works with Gmail, Outlook, Fastmail and
   iCloud: mail to `you+jobs@gmail.com` arrives in the `you@gmail.com` inbox, and portals
   see an address of their own. Set it on the dashboard (Profile, Accounts and mail) or in the terminal:

   ```bash
   otium settings set pipeline.accounts.address you+jobs@gmail.com
   ```

   A second one (`pipeline.accounts.reserve`) is needed only once a portal blocks the first.

2. Get a password for IMAP.
   - **Gmail:** turn on 2-Step Verification, then create an app password at
     <https://myaccount.google.com/apppasswords>. Google Workspace accounts may need the
     administrator to allow IMAP.
   - **iCloud:** create an app-specific password at <https://account.apple.com>.
   - **Outlook, Fastmail, GMX:** an app password if the account offers one, else the
     account password.

3. Store the password in the login Keychain (it is never written to a file):

   ```bash
   bash scripts/keychain-setup.sh imap
   ```

4. Add the server on the dashboard (Profile, Accounts and mail) or in the terminal:

   ```bash
   otium settings set mail.imap_host imap.gmail.com
   otium settings set mail.imap_user you@gmail.com
   ```

   The port (`mail.imap_port`) is 993 unless you change it; 143 connects without TLS. Restart Otium afterwards.

   | Mailbox | Host |
   | --- | --- |
   | Gmail | `imap.gmail.com` |
   | Outlook, Hotmail | `outlook.office365.com` |
   | iCloud | `imap.mail.me.com` |
   | Fastmail | `imap.fastmail.com` |
   | GMX | `imap.gmx.net` |

5. Check it. This signs in and searches the inbox without opening any mail:

   ```bash
   otium doctor
   ```

The pipeline reads the inbox and, when the server marks them, the junk and trash folders, so a mail filter that moves portal mail away does not hide a verification code.

## Mailflare

The setup is in [setup by hand](manual-setup.md#2-account-mailbox-on-mailflare), steps 2 and 3. Set
`mail.mailflare_url` (`MAILFLARE_MCP_URL`) in the settings and store the key with
`bash scripts/keychain-setup.sh mailflare`.

## None

Leave the IMAP and Mailflare settings out, and empty the account address
(`pipeline.accounts.address`). The agent then makes no portal accounts: a job that needs one is
flagged for you (kind `login`). Replies and confirmation mails are not read, so a
submission without a confirmation page stays in Needs you until you check it.

## When both are set

`mail.provider` (`AUTOPILOT_MAIL`: `imap`, `mailflare` or `none`) in the settings decides. Without it,
IMAP wins over Mailflare.
