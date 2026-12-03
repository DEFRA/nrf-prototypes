---
# A commitment (app/views/lpa-manage-1/view-record.html). The heading
# is the record's NRL reference; `text:` holds the rest of the page's words.
# The review options sit at the bottom of the page, none chosen, and
# Confirm returns to the dashboard. A record In review offers the first
# three options (rejecting asks why on reject-commitment and is final;
# later keeps it In review and notes it on the timeline). Once its
# commitment details are reviewed the planning stage options (`step:
# planning`) take their place: they set the planning application's stage
# (see records.yaml), and each shows only at the stages in its `stages`.
# Refused asks to confirm on planning-refused, and Withdrawn on
# withdraw-commitment (withdrawing is final, like rejecting). A stage none
# lists offers no options; a granted one shows `grantedText` and the
# `judicialReview` link in an inset instead, and a refused one
# `refusedText` and the same link. A planning variation
# shows the new planning application reference and the original one. A
# record linked to another (a variation the developer made a commitment
# for, and the original application's) links to it; `linkedOriginal` and
# `linkedVariation` say which way. A granted outline planning application
# has an Add a reserved matters application button below its planning
# details, opening the reserved matters questions. Those saved are
# listed in the planning details. A full planning application not linked
# with another record (and not rejected) has an Add a planning amendment
# button there instead, opening "Enter the planning application reference
# for this amendment".
type: custom
rows:
  - heading: Commitment details
  - include: commitment-summary
  - key: Number of housing units
    value: '{{ commitment.units }}'
  - heading: Planning details
  # Once granted, the planning type the officer gave with the decision
  - key: Planning type
    value:
      when: { key: record.planningDecision.planningTypeLabel, truthy: true }
      then: '{{ record.planningDecision.planningTypeLabel }}'
      else: '{{ commitment.planningType }}'
  - key: Amendment
    value: 'Yes'
    when: { key: record.variation, truthy: true }
  - key: Planning application reference
    value: '{{ record.planningReference }}'
    when: { key: record.originalPlanningReference, falsy: true }
  - key: Amendment planning application reference
    value: '{{ record.planningReference }}'
    when: { key: record.originalPlanningReference, truthy: true }
  - key: Original planning application reference
    value: '{{ record.originalPlanningReference }}'
    when: { key: record.originalPlanningReference, truthy: true }
  - key: Linked commitment
    value: '{{ record.linkedText }}'
    when: { key: record.linkedText, truthy: true }
  - key: Planning application stage
    value: '{{ record.planningStage.label }}'
  # The planning decision details given with Granted
  - key: Planning decision reference
    value: '{{ record.planningDecision.reference }}'
    when: { key: record.planningDecision.reference, truthy: true }
  - key: Number of units
    value: '{{ record.planningDecision.units }}'
    when: { key: record.planningDecision.units, truthy: true }
  - key: Description of the relevant development
    value: '{{ record.planningDecision.description }}'
    when: { key: record.planningDecision.description, truthy: true }
  - key: Commencement date
    value: '{{ record.planningDecision.commencementDate }}'
    when: { key: record.planningDecision.commencementDate, truthy: true }
  - key: Reserved matters applications
    value: '{{ record.reservedMattersText }}'
    when: { key: record.reservedMattersText, truthy: true }
  - key: Added by
    value: '{{ record.officer }}'
  - key: Reviewed by
    value:
      when: { key: record.reviewedBy, truthy: true }
      then: '{{ record.reviewedBy }}'
      else: Not reviewed yet
options:
  - label: I have reviewed this commitment
    value: reviewed
    hint: The details match a validated planning application
  - label: I want to reject this commitment
    value: rejected
    hint: The details are incorrect or don't match a validated planning application
  - label: I want to review this later
    value: review-later
  # Once the commitment details are reviewed: each shows only while the
  # planning application is at one of its `stages`
  - label: Granted
    value: granted
    step: planning
    stages: [applied, under-appeal, judicial-review]
  - label: Refused
    value: refused
    step: planning
    stages: [applied, under-appeal, judicial-review]
  - label: Withdrawn
    value: withdrawn
    step: planning
    stages: [applied]
errors:
  required: Select a new status for this commitment
  stageRequired: Select the stage the planning application has reached
button: Confirm
text:
  successTitle: Success
  added: This commitment is ready for review
  # A variation the developer made a commitment for; {reference} is the
  # existing commitment it is linked with
  addedLinked: This commitment is ready for review and linked with existing commitment {reference}
  # Once a planning variation's reference is added
  variationAddedTitle: Commitment updated
  variationAdded: Amendment planning application reference added
  viewCertificate: View full certificate
  # Below the red line boundary map: a zipped shapefile of the boundary
  downloadBoundary: Download boundary shape file
  statusLegend: Have you reviewed this commitment?
  # Once the commitment details are reviewed
  planningLegend: What was the outcome of the planning application?
  # PLACEHOLDER COPY: in an inset in place of the radios once the planning
  # application is granted, above a link (to # for now)
  grantedText: Planning permission has been granted. You do not need to update this commitment unless the decision is challenged.
  judicialReview: Tell us if this planning decision goes to judicial review
  # PLACEHOLDER COPY: the same inset once the planning application is
  # refused (confirmed on planning-refused), above the same link
  refusedText: Planning permission has been refused. You do not need to update this commitment unless the decision is challenged.
  # Below the planning details of a granted outline application
  addReservedMatters: Add a reserved matters application
  # Below the planning details of a full planning application not linked
  # with another commitment
  addAmendment: Add a planning amendment
  # In place of the radios once rejected, under its own heading
  rejectedHeading: Review options
  rejectedFinal: This commitment has been rejected. Its status cannot be changed.
  # PLACEHOLDER COPY: the same once withdrawn (on withdraw-commitment)
  withdrawnFinal: This commitment has been withdrawn and the developer has been asked to cancel it. Its status cannot be changed.
  warning: Warning
  timelineHeading: Commitment history
  timelineAdded: Planning application reference added to commitment
  timelineStatus: Status changed to
  timelineReviewLater: Marked to review and confirm later
  timelineStage: Planning application stage changed to
  timelineVariation: Amendment added
  timelineReservedMatters: Reserved matters added
  # PLACEHOLDER COPY: a reserved matters application's number of units in
  # the planning details; {units} is the number
  reservedMattersUnits: '{units} units'
  # The success banner once reserved matters are saved on
  # reserved-matters-check-answers; {reference} is the one just added
  reservedMattersAddedTitle: Success
  reservedMattersAdded: Reserved matters {reference} has been added to this commitment
  # After the NRL reference of a linked commitment, in brackets
  linkedOriginal: original planning application
  linkedVariation: amendment
  # The "I have reviewed this commitment" hint on a record linked to
  # another, in place of the option's own
  reviewedHintLinked: The details match validated planning applications
  timelineComment: Comment
  by: by
  at: at
actions:
  - text: Manage commitments
    kind: link
    goto: dashboard
---

# {{ record.reference }}

## Red line boundary from the commitment certificate

::::if record.status.shown equals in-review
:::inset
Compare this with the red line boundary on the planning application, it should match.
:::
::::

:::map commitment.boundary os
:::
