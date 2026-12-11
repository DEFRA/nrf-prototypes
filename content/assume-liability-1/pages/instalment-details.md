---
type: radios
# The levy details sit between the question and the options
bodyFirst: true
options:
  - label: Yes, I agree to these payment terms and will pay in instalments
    value: 'Yes'
  - label: No, pay in full
    value: 'No'
errors:
  required: Select yes if you accept the nature restoration levy amount
button: Continue
---

# Confirm these payment terms

The amount of the levy may have changed since your commitment. The charging schedule may have been updated or inflation might have been applied.

## Details of the Environmental Delivery Plan (EDP)

Your relevant development is planned in: {{ record.edp }}.

## Total levy amounts

### Provisional nature restoration levy amount: £{{ record.levyAmount }} (plus VAT)

The provisional amount is calculated from the charging schedule in the relevant EDP.

### Inflation-adjusted nature restoration levy amount: £{{ record.levyAmount }} (plus VAT)

The inflation-adjusted amount shows the indicative levy amount for the year this commitment was issued.

Inflation adjustments will continue to apply until the total levy amount has been paid, including on all instalments.

## Instalment amounts

If you confirm you want to pay using an instalment plan, your payment will be made up of 3 instalments.

### Levy instalment amounts based on inflation-adjusted nature restoration levy amount: £{{ record.levyAmount }} (plus VAT)

- first instalment: £{{ record.instalmentAmounts.0 }} (plus VAT)
- second instalment: £{{ record.instalmentAmounts.1 }} (plus VAT)
- third instalment: £{{ record.instalmentAmounts.2 }} (plus VAT)

:::details How the nature restoration levy was calculated
The levy has been calculated from the details you submitted and the charging schedule for the relevant EDP. [Read about the charging schedule for the EDP (opens in new tab)](#).
:::
