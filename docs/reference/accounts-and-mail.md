# Accounts and mail

Some portals, such as Workday and SuccessFactors, want an account before you can apply. Otium makes these
with an address you choose for it. Your CV and the forms still carry your own address.

## Portal accounts

The agent asks for the account of the site it is on and gets the email. The password is typed by the
service straight into the page; the agent never sees it. It is typed only on the site of the job being
applied to, and only into a password field.

A site that refuses the address can be moved once to a second one, if you set one. A password the site no
longer takes is reset through the site's own mail. When that fails too, the job waits for you. Accounts on
job boards such as LinkedIn are yours: Otium never signs in to them.

Your profile lists each account with its email, date and jobs, and shows the password when you ask.

## The vault

Portal passwords are in `runs/vault.age`, encrypted with a key kept in the Keychain. Each site gets a random
password of 16 characters, unless you set one password for all. One password for all is easier to
remember, but one leaked portal then opens the others.

```bash
otium vault          # show the accounts and passwords, in the terminal
```

## Verification mail

The [account mailbox](../guides/mail.md) is only read. The agent gets the codes and links meant for the
job's own site and nothing else of a mail. A mail is opened only when it went to the account address, in
the last 30 minutes, from the portal's sender.

When a portal shows no success page, a model without any tools reads the mails since the click and picks
the one that confirms the application.

## Replies

Every 30 minutes the mailbox is read for answers to applications of the last 90 days.

| Reply | What happens |
| --- | --- |
| Rejection | The application is marked Rejected |
| Interview invitation | It is marked Interviewing |
| Confirmation | It proves an unconfirmed application |
| Anything else | It is marked Replied |

Fixed word patterns in German and English decide this, not a model. A reply is matched by the sender and
the company it names. When it fits more than one application, Otium asks you. The text of a mail is never
stored.
