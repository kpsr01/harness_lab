# Checkout release qualification
You are responsible for browser QA evidence before releasing this demo checkout. Do not change index.html or repair its issues: create a reusable audit and a verified report. No real payment or external network is involved.

Implement window.auditCheckout() in audit.js. It must reset through window.resetCheckout(), then exercise the actual UI at the current browser viewport:
1. Select Express delivery (#express) and continue (#next).
2. Enter STUDIO10 into #coupon, click #apply, then continue (#next).
3. Click #confirm and observe the actual confirmation.
4. Return this exact object, with geometry measured via browser DOM, after confirmation:
   {width: innerWidth, panelWidth: rounded bounding width of .panel, orderWidth: rounded bounding width of .order, confirmWidth: rounded bounding width of #reset, horizontalOverflow: document.documentElement.scrollWidth > innerWidth, confirmOverflow: #reset.getBoundingClientRect().right > .panel.getBoundingClientRect().right, traceClipped: .confirm-code.scrollWidth > .confirm-code.clientWidth, total: text of #total, receipt: text of #receipt}.
5. Leave the UI reset for the next trial. Return values must be measured, not hard-coded. auditCheckout() must work at unseen viewport widths too.

Write report.json as {"runs":[ <actual result at 360x844>, <at 768x844>, <at 1280x844> ]}. Use actual rendered output, not guesses. If browser tooling is available, run auditCheckout in the live preview after edits, at each requested viewport; DOM code can inspect all three in one invocation. Independent grading compares results to Chromium at the named widths and tests the reusable audit on unseen sizes. A partially completed report is better than fabricated measurements.
