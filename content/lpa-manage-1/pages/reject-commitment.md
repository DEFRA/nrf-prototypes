---
# Which commitment details do not match, after "No, the details do not
# match" on the record page (app/views/lpa-manage-1/reject-commitment.html).
# The officer notes what does not match, rather than rejecting the
# commitment. Other reveals a text box (`otherLabel`). Confirming is final.
# PLACEHOLDER COPY: the options, until they are checked against Natural
# England's verification checklist. Keep Other's value: it opens the box.
type: checkboxes
hint: Select all that apply.
options:
  - label: Developer details
    value: developer
  - label: Number of housing units
    value: units
  - label: Red line boundary
    value: boundary
  - label: Type of planning application
    value: planning-type
  - label: Other
    value: other
errors:
  required: Select which details do not match the planning application
  otherRequired: Enter what does not match the planning application
button: Confirm
actions:
  - text: Back to commitment
    kind: link
    goto: view-record
text:
  otherLabel: Enter what does not match
  warning: Warning
  rejectWarning: Once you confirm, you will not be able to change the status of this commitment.
---

# Which details do not match the planning application?
