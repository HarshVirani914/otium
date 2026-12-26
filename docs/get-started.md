# Get started

This takes you from nothing to your first real application. Until the last step nothing is sent:
Otium practises, and you read what it would have sent.

You need a Mac, [Node.js 26](https://nodejs.org) or newer, git, Google Chrome, and your CV.

## 1. Set it up

```bash
npm create otium
```

This downloads the newest release of Otium into `./otium` and starts the guided setup.
Without npm create you get what was merged last, released or not:

```bash
git clone https://github.com/HarshVirani914/otium.git
cd otium
./otium init
```

The setup goes step by step: tools, your agent, your data folder, your details, your CV, what you are
looking for, the mailbox, the model, passwords and notifications. Each step shows what is already set
and offers to keep it, so you can stop and run `otium init` again at any time. Secrets go into the
macOS Keychain, never into a file.

If you leave early, the dashboard goes on with a
[guided setup](guides/dashboard.md#guided-setup) of its own and asks only what is still missing.

The last step makes the `otium` command available everywhere. Until then, type `./otium` inside the
folder.

## 2. Start it

```bash
otium start
otium open
```

The second command opens the dashboard in your browser. `otium status` shows what is running, and
`otium doctor` checks the whole setup and names a fix for each problem.

## 3. Approve a base CV

Otium writes every CV from a **base CV**: one you have read and approved, for one kind of role. On the
**CVs** page, open **Base CVs**, make a draft, change what you do not like, and approve it. Nothing is
written for a job before you have approved one.

## 4. Say what you are looking for

On the **Jobs** page choose **Edit searches** and add the job titles, places and kinds of work you want.
Company pages and the Bundesagentur für Arbeit are read without a login.

To read LinkedIn, XING, StepStone or Indeed too, switch them on there and sign in once, with Otium
stopped:

```bash
otium stop
otium login
otium start
```

A Chrome window opens for Otium alone, separate from your own. Otium never types these passwords.
Automated use can break a board's terms, so switch on only what you are ready to risk.

## 5. Let it practise

On the **Autopilot** page choose **Practise first**. Otium picks jobs, writes the documents and fills in
the forms, and stops before Send. Then read what it made:

- **Autopilot** lists each job with its CV and letter.
- **Applications**, **Needs you** lists what it could not do alone and why. Answer there; Otium remembers
  your answer for the next form.

## 6. Send for real

When you are happy with what you read, choose **Send by itself** on the **Autopilot** page. The jobs it
practised on are applied to then, once each. The same page sets how many go out per day and on which
days. Start with a low number and look at each application for the first days.

To stop, switch Autopilot off on the same page, or run `otium stop`.

## Next

- [The dashboard](guides/dashboard.md): what each page is for
- [Running Otium](guides/running.md): the Mac app, starting on a schedule, updating, silent mode
- [Troubleshooting](guides/troubleshooting.md): when something does not work
