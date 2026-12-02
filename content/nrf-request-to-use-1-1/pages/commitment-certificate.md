---
type: document
title: Nature restoration levy – commitment certificate {{ nrlReference }}
text:
  # A contents list beside the certificate, linking to each of its ##
  # headings. Take the # off the line to show it
   contentsTitle: Contents
  # The contents list sits above the print link; take the # off the line
  # to move it below the print link instead
  # contentsBelowShare: true
  # The print link beside the certificate, which opens the print window
  # (where the user can also save it as a PDF). Put a # in front of the
  # line to hide the link, its heading and the copy above and below it
   printLink: Save or print this certificate
  # The heading above the print link
   printLinkHeading: Share this certificate with your local planning authority
  # Optional copy above or below the print link, in markdown (paragraphs,
  # **bold**, [links](...)). Take the # off a line to use it; for more than
  # one paragraph, start with | and indent the lines under it
   printLinkBefore: Save as a PDF or print this certificate to send as part of your planning application.
  # printLinkAfter: Choose **Save as PDF** in the print window to keep a copy.
  # Copy shown under the heading in place of the print link when JavaScript
  # is off, in markdown. Put a # in front of the line to hide the whole
  # section instead
   printLinkNoJs: Use your print option to save as a PDF or print this certificate.
---

# Nature restoration levy – commitment certificate

:::if account.accountType in agent,company
**Full name:** {{ developerDetails.fullName or yourAddress.fullName or account.fullName }}\
**Business name:** {{ account.organisationName or account.businessName }}\
**Address:** {{ developerDetails.addressLine1 or yourAddress.addressLine1 }}, {{ developerDetails.town or yourAddress.town }}, {{ developerDetails.postcode or yourAddress.postcode }}\
**NRL reference:** {{ nrlReference }}\
**Date of issue:** {{ certificate.issueDate }}\
**Expiry date:** {{ certificate.expiryDate }}
:::

:::if account.accountType notIn agent,company
**Full name:** {{ developerDetails.fullName or yourAddress.fullName or account.fullName }}\
**Address:** {{ developerDetails.addressLine1 or yourAddress.addressLine1 }}, {{ developerDetails.town or yourAddress.town }}, {{ developerDetails.postcode or yourAddress.postcode }}\
**NRL reference:** {{ nrlReference }}\
**Date of issue:** {{ certificate.issueDate }}\
**Expiry date:** {{ certificate.expiryDate }}
:::

## Details of the relevant development

The relevant development is planned to have housing with a total of {{ residentialBuildingCount | plural "unit" }}.

### Red line boundary

:::map redlineBoundaryPolygon
:::

## Environmental Delivery Plan (EDP)

{{ edpName }}.

## Nature restoration levy amount

### Provisional nature restoration levy amount

£{{ levyAmount }} (plus VAT)

The provisional amount is calculated from the charging schedule in the relevant EDP.

### Inflation-adjusted nature restoration levy amount

£{{ levyAmount }} (plus VAT)

The inflation-adjusted amount shows the indicative levy amount for the year this commitment was issued.
Inflation adjustments will continue to apply until the total levy amount has been paid.

## Commitment details

This commitment may be relied upon through the planning application process to disapply the relevant environmental obligations that would otherwise have arisen because of the environmental impact of the development. 

For the purposes of this commitment, that obligation is the {{ edp.obligation }}.

All other environmental impacts of the development will need to be addressed through other environmental assessment processes such as a [habitats regulations assessment (opens in new tab)](https://www.gov.uk/guidance/habitats-regulations-assessments-protecting-a-european-site). 


### What this commitment enables

For the purposes of section 72 of the Planning and Infrastructure Act 2025, this certificate confirms you have committed to pay the nature restoration levy. 

A local planning authority will accept this commitment certificate as part of any planning and decision-making processes, provided the details that were given to inform this commitment cover the relevant development for which a planning application is made.

Your commitment will expire after 6 months from the date of issue stated above, unless an application for planning permission is made.

[Read our guidance on cancelling your commitment (opens in new tab)](*) and the options available to you.

### Planning conditions to be imposed 

Regulation 5 of the nature restoration levy regulations ("Levy Regulations") 2026, requires the local planning authority to impose the statutory pre-commencement planning condition, requiring payment of the levy in full or the first instalment prior to commencement. This applies to any grant of permission relying on a commitment to pay the nature restoration levy.

In accordance with the requirements of the Environmental Delivery Plan set out above the local planning authority may be required to impose additional conditions as conservation measures where relevant.

| Planning condition                              | Condition to be imposed\*                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Statutory Nature Restoration Levy Condition** | Development must not begin before either: liability to pay the levy is discharged, or if the levy is to be paid by instalments, liability to pay the first instalment is discharged.                                                                                                                                         |
| **Non-mains drainage (where relevant)**                          | The development shall not be occupied unless a package treatment plant is installed on the site and operational to manage foul water; with operating efficiency rates achieving a discharge concentration of 5mg/l for Total Phosphorus and 27 mg/l for Total Nitrogen or lower, that will be maintained thereafter for the lifetime of the development. |

\*Planning decision-makers may make limited and reasonable amendments to planning conditions (with the exception of the statutory pre-commencement condition), to ensure conditions are operable for specific developments providing the intended outcome is maintained.


[See guidance for local planning authorities on handling commitment certificates throughout the planning process (opens in new tab)](#)

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)\
Telephone: 0300 060 3900\
Monday to Friday, 10am to 4pm, except bank holidays

[Find out about call charges (opens in new tab)](https://www.gov.uk/call-charges)

