---
type: input
field: _passcode
remember: false
label: Verification code
labelHidden: true
width: 20
errors:
  required: Enter the verification code
button: Continue
actions:
  - text: Request a new code
    kind: link
    goto: sign-in-passcode
---

# Enter the verification code

:::inset
We have sent a 6-digit verification code to **{{ signInEmail }}**
:::

It may take a few minutes to arrive and will expire in 10 minutes.

:::details If the verification code has not arrived
Check your spam or junk folder.

[Use a different email address](./sign-in)
:::
