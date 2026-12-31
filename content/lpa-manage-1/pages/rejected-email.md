---
# PLACEHOLDER COPY: the email the developer gets when the council rejects
# their commitment (Confirm on reject-commitment). `record.rejection` is
# the details the officer chose and, for Other, what they typed.
type: content
layout: email
title: Email sent from the Nature Restoration Fund service
---

:::inset
**To:** {{ commitment.fullName or "Trevor Barker" }} (developer)

**Subject:** Nature restoration levy – your commitment has been rejected
:::

# {{ record.council or "Scarfolk Council" }} has rejected your commitment

## NRL reference: {{ record.reference or "NRL-123456" }}

**Planning application reference:** {{ record.planningReference or "2026/0412/FUL" }}

**Details that do not match:** {{ record.rejection.reason or "Number of housing units" }}

:::if record.rejection.comment
**Comment from the council:** {{ record.rejection.comment }}
:::

[Placeholder: what this means for the developer, and what they need to do next]

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England and give the NRL reference number.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)\
Telephone: 0300 060 3900\
Monday to Friday, 10am to 4pm, except bank holidays
