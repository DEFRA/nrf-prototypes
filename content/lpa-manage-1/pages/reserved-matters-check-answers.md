---
# Submit adds the reserved matters application to the commitment and
# returns to it, which says so (hooks.js)
type: check-answers
caption: '{{ reservedMattersRecord }}'
rows:
  - key: Planning application reference
    value: '{{ reservedMattersReference }}'
    change: reserved-matters-reference
    changeHidden: planning application reference
  - key: Number of units
    value: '{{ reservedMattersUnits }}'
    change: reserved-matters-units
    changeHidden: number of units
  - key: Description
    value: '{{ reservedMattersDescription }}'
    change: reserved-matters-description
    changeHidden: description
actions:
  - text: Submit
    kind: submit
  - text: Cancel
    kind: link
    goto: view-record
---

# Check the reserved matters application details

