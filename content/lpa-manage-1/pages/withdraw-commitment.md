---
# Withdrawing a commitment, after choosing Withdrawn on the record page.
# Confirm withdraws it for good (its status and planning application stage
# become Withdrawn), notes the email to the developer on its history
# (`emailSent`) and returns to the dashboard, where it joins the rejected
# commitments. PLACEHOLDER COPY: the heading and `emailSent`.
type: content
actions:
  - text: Confirm
    kind: submit
  - text: Back to commitment
    kind: link
    goto: view-record
text:
  # On the record's history, under "Status changed to withdrawn"
  emailSent: Developer emailed to ask them to cancel their commitment
---

# Are you sure you want to withdraw this commitment?

:::warning
You should only withdraw a commitment if the developer has asked you to. Withdrawing a commitment will send an email to the developer asking them to cancel their commitment.
:::
