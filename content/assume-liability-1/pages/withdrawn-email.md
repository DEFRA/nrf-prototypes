---
# DRAFT COPY: the email the service sends when a council withdraws a
# commitment (the LPA journey's withdraw-commitment, which councils only do
# when the developer asks), asking the developer to cancel it. The
# commitment is the one with `withdrawn` in records.yaml. Its link carries
# on to signing in, then the home page, where the commitments box says
# To do and the commitment is "To be cancelled".
type: content
layout: email
title: Email sent from the Nature Restoration Fund service
---

:::inset
**To:** {{ account.email or "trevor.barker@fenlandhomes.co.uk" }}

**Subject:** Nature restoration levy – you need to cancel your commitment
:::

# {{ withdrawnCommitment.withdrawnBy }} has withdrawn your commitment, you now need to cancel it

## NRL reference: {{ withdrawnCommitment.reference }}

{{ withdrawnCommitment.withdrawnBy }} has withdrawn your commitment to pay the nature restoration levy for your development at {{ withdrawnCommitment.site }} (planning application reference {{ withdrawnCommitment.planningReference }}).

You cannot use this commitment with a planning application. You need to cancel it.

:::inset
**[Sign in to cancel your commitment](./$next)**
:::

If you did not ask {{ withdrawnCommitment.withdrawnBy }} to withdraw this commitment, contact them.

## If you still want to use the nature restoration levy

You will need to get a new quote for this development.

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England and give the NRL reference number.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)\
Telephone: 0300 060 3900\
Monday to Friday, 10am to 4pm, except bank holidays
