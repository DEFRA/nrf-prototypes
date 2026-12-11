---
# PLACEHOLDER COPY: the email confirming liability, with a link to the
# liability notice
type: content
layout: email
title: Email sent from the Nature Restoration Fund service
---

:::inset
**To:** {{ account.email or "trevor.barker@fenlandhomes.co.uk" }}

**Subject:** Nature restoration levy – you are now liable to pay
:::

# You are now liable to pay the nature restoration levy

## Who is liable

:::if sharedLiability

- {{ signatories.0.fullName }}, {{ signatories.0.organisation }} (lead developer)
  :::each person in otherSignatories

- {{ person.fullName }}, {{ person.organisation }}

:::

:::

:::if not sharedLiability
{{ signatories.0.fullName }}, {{ signatories.0.organisation }}
:::

## The development

**NRL reference:** {{ recordReference }}\
**Site address:** {{ record.site }}\
**Local planning authority:** {{ record.lpa }}\
**Planning reference:** {{ record.planningReference }}\
**Description of development:** {{ record.description }}

## Nature restoration levy

You are liable to pay the nature restoration levy charged under Part 3 of the Planning and Infrastructure Act 2025 in relation to the relevant development set out above.

## Levy amount due

### Provisional nature restoration levy amount: £{{ record.levyAmount }} (excluding VAT)

The provisional amount is calculated from the charging schedule in the relevant EDP.

### Inflation-adjusted nature restoration levy amount: £{{ record.levyAmount }} (excluding VAT)

The inflation-adjusted amount shows the indicative levy amount for the year this commitment was issued.

Inflation adjustments will continue to apply until the total levy amount has been paid.

The levy amount has been calculated from the details of the relevant development specified above. [Read about requesting a review and appealing against the calculation of the levy amount](*).

:::if howToPay equals instalments

### Instalment amounts

The levy will be paid in 3 instalments:

- first instalment: £{{ record.instalmentAmounts.0 }} (excluding VAT)
- second instalment: £{{ record.instalmentAmounts.1 }} (excluding VAT)
- third instalment: £{{ record.instalmentAmounts.2 }} (excluding VAT)

:::

:::if howToPay notEquals instalments

## Paying the levy in full

The total levy amount is to be paid in full, as set out in the payment terms agreed when assuming liability. An invoice will be issued to the lead developer after the 28-day review period has ended unless a review is outstanding. Payment must then be made within 30 days from the date specified on the invoice.
:::

:::if howToPay equals instalments

## Paying the levy in instalments

The first instalment must be paid before commencement of development to meet the pre-commencement planning condition imposed.

:::

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)\
Telephone: 0300 060 3900\
Monday to Friday, 10am to 4pm, except bank holidays

[Find out about call charges (opens in new tab)](https://www.gov.uk/call-charges)
