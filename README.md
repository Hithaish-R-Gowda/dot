# Dotdesk setup guide

Dotdesk is a workplace IT support website. It answers common questions from its runbook, analyzes attachments, and can create or follow a Payroll incident. The demo lets you approve a worker restart and verify that Payroll goes from HTTP 503 to 200.

## Run the Dotdesk website in VS Code

1. Install Node.js **22.12 or newer** and open the project folder in VS Code.
2. Select **Terminal → New Terminal**. Run the commands from the folder that contains both `package.json` and `server.mjs`. If they’re inside a `dotdesk` folder, run `cd dotdesk` first.
3. In the Windows terminal, run:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [Dotdesk](http://127.0.0.1:4317) in your browser and keep the terminal running. After changing the frontend, run `npm.cmd run build` again, then refresh the page. To stop the server, press **Ctrl+C** in its terminal.

The local runbook and Payroll demo work without an API key. For Gemini fallback and PDF or image analysis, create a file named `.env` next to `package.json`, add your own key, and restart the server.

```dotenv
GEMINI_API_KEY=your_key_here
```

Gemini receives the unmatched workplace IT question, recent exchanges, and any attachment content used for analysis. The default model is `gemini-3.5-flash-lite`. Set `GEMINI_MODEL` in `.env` to use another model.

## Open the HTML runbook

Double-click [dotdesk-runbook.html](dotdesk-runbook.html) to open it in a browser. It works offline and includes a demo walkthrough and an interactive 1–5 jury scorecard. There’s nothing to install for this page.

## What the main files do

| File or folder | What it does |
| --- | --- |
| `src/App.jsx` | Chat, conversation sidebar, attachments, and fix history |
| `src/Avatar.jsx` | Animated assistant face |
| `src/styles.css` | Layout and theme |
| `server.mjs` | Serves the website and handles tickets, approvals, and Payroll health checks |
| `runbook/rules.json` | Editable support topics, matching rules, and answers. Restart after editing. |
| `runbook/index.mjs` and `runbook/attachments.mjs` | Runbook matching, Gemini fallback, and file decoding |
| `.data/tickets.json` | Generated locally to preserve ticket and repair history |

Chat conversations are saved in the current browser. **Attach file** accepts UTF-8 text, logs, CSV, JSON, Markdown, PDF, PNG, JPEG, or WebP files up to 3 MB. Chat history stores findings and filenames.

## Try the demo

1. Ask “How do I connect to VPN?” Expect an answer labeled **Runbook**.
2. Click **Trigger demo outage**, send “Payroll won’t open,” and submit the ticket after reviewing the HTTP 503 evidence.
3. To try duplicate detection, open **New chat**, report the same issue with different wording, and choose **Follow incident**.
4. Click **Approve & run recovery**. Open **Fix history** to see the runbook, approval, worker restart, and verified HTTP 200 response.
