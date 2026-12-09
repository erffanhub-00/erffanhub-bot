# Security Policy

## Supported versions

Only the latest release / current `main` is supported with security
fixes.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub Security
Advisories (the repository's **Security** tab → **Report a
vulnerability**). Do not open a public issue for a security problem,
and do not include real tokens, ids, card numbers, phone numbers or
other personal data in a report — describe the issue with
placeholders.

You can expect an acknowledgement within a few days. This is a
small personal project, so fixes land on a best-effort basis.

## Configuration hygiene

The committed `tgcloud/lib/config.js` contains placeholders only
(`0` / `''`). Real owner/channel/group ids and the top-up card
number are filled in locally before deploy and must never be
committed; the cleanup Worker's values are set as Worker secrets at
deploy time. If a real value was ever committed, treat it as public:
replacing it in the working tree does not remove it from history.
