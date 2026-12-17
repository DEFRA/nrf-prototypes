---
# PLACEHOLDER copy, after the LPA's "Are you sure the commitment details
# match the planning application?" (content/lpa-manage-1/pages/confirm-review.md).
# Yes to "Are you ready to assume liability...?" leads here; ticking the box
# carries on to paying. "The details do not match" leads to telling the
# council.
type: checkboxes
bodyFirst: true
options:
  - label: I confirm I have checked the details of this commitment against the planning permission and they match.
    value: confirmed
errors:
  required: Confirm you have checked the details of this commitment against the planning permission
button: Continue
actions:
  - text: The details do not match
    kind: link
    goto: details-do-not-match
---

# Do the details of this commitment match the planning permission?

The developer details, the number of housing units, the red line boundary and the type of planning application should match the planning permission granted by {{ record.lpa }}.

Make sure you have compared them with the planning permission before you assume liability to pay the nature restoration levy.
