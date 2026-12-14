Write a spec for the feature below with the `sdd-engineering:write-spec` skill.

This is a headless run: there is no one to answer questions, so do not ask any. For every open
`NC-n` the agent returns, take its recommended default as the user's answer and run the RESOLVE
pass, so that no question is left open. Nobody has approved the spec in this run. Finish with the
skill's REPORT step.

---

**Feature brief — time-of-day greeting** (input type: feature request)

Replace the fixed "Hello there" with "Good morning", "Good afternoon" or "Good evening", chosen by
the visitor's local time, in the greeting banner
(`apps/web/src/components/GreetingBanner/GreetingBanner.js`).
