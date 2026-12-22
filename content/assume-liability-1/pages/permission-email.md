---
# PLACEHOLDER COPY: the email the service sends once planning permission
# is granted. Its link carries on to signing in.
type: content
layout: email
title: Email sent from the Nature Restoration Fund service
---

:::inset
**To:** {{ account.email or "trevor.barker@fenlandhomes.co.uk" }}

**Subject:** Nature restoration levy – planning permission granted
:::

# Planning permission has been granted for your development, you can now assume liability to pay the nature restoration levy

## NRL reference: {{ grantedRecord.reference or "NRL-123456" }}

Planning permission has been granted for your development at {{ grantedRecord.site or "Land off Frogshall Lane, Wymondham" }} (planning application reference {{ grantedRecord.planningReference or "2026/0412/FUL" }}).

You must only assume liability to pay the nature restoration levy when you are ready to commence development, because this will trigger payment of the levy.

:::inset
**[Sign in to manage the nature restoration levy](./$next)**
:::

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England and give the NRL reference number.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)\
Telephone: 0300 060 3900\
Monday to Friday, 10am to 4pm, except bank holidays
