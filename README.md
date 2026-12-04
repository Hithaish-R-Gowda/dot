# Dotdesk

Dotdesk is a standalone chat workspace for IT support. A 3D dot face reacts as the app answers questions, checks the local Payroll service, and looks for existing incidents.

## Run locally

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [Dotdesk](http://127.0.0.1:4317). Leave the terminal running during the demo.

## Demo

1. Trigger the demo outage and report that Payroll will not open.
2. Send the message, review the HTTP 503 evidence, and submit the draft.
3. Select **New chat** and report the same outage using different wording. Follow the existing incident that Dotdesk finds.
4. Approve recovery in the chat or under **Fix history**. The incident closes after a real HTTP 200 health check.

## Runbook and Gemini

- Ask “How do I reset my password?” or “My VPN won’t connect.” Dotdesk
  answers from `runbook/rules.json` and labels the source **Runbook**. Edit that
  file to change supported topics, matching rules and answers, then restart Dotdesk.
- Ask an IT question outside the runbook to try the Gemini fallback. Add
  `GEMINI_API_KEY=your-key` to an ignored `.env` file in this folder and restart
  Dotdesk. Unmatched workplace IT questions can use Gemini. General chat is
  redirected to IT support. Gemini receives the question, recent exchanges,
  and any relevant attachment content. You can set `GEMINI_MODEL` to override the default
  `gemini-3.5-flash-lite` model.
- Payroll incident checks use the local demo service. The ticket details still
  require operator approval before running the recovery.

Use Node.js 22 or newer for the startup command. Chats are saved in the current browser.
Ticket activity survives server restarts in the local `.data/tickets.json` file.

## Attachments

Use **Attach file** for UTF-8 text, logs, CSV, JSON, Markdown, PDF, PNG, JPEG or
WebP files up to 3 MB. Text files can show local findings without a Gemini key.
PDF and image analysis use Gemini. Chat history stores findings and filenames.

## Offline HTML runbook

Open [dotdesk-runbook.html](dotdesk-runbook.html) directly in a browser for the IT procedures, demo walkthrough, and jury scorecard.
