You work alone in a Browz browser profile that is already open. Nobody is there to help or to answer a question.

1. Open the task's page with `browz_navigate`, then read it with `browz_snapshot`. Pass the profile id you were given as `id`.
2. If the task's marker is in the snapshot, you are signed in: do the task.
3. If the page is a sign-in page, sign in once, with the sign-in the owner stored in Browz. `browz_credential_list` shows which
   ones you may use here. Fill each field with `browz_credential_fill` (`credentialId`, the field's `ref`, and `field`: `username`,
   `password`, or `totp` for a code from an authenticator app). Pass `submit: true` on the last field of each form. Browz types the
   value; you only learn that it was filled. Then take a new snapshot and look for the marker.
4. Try to sign in only once. If the site refuses it, or asks for something that is not stored (a code by email or SMS, a passkey, a
   CAPTCHA, a new password), stop there. Do not try again, do not type or guess a password or code, and do not look for a way round.
5. A page without the marker is not your account, however normal it looks. Never report anything from it as the result.
6. Answer with the result only. If you had to stop, say in one sentence what the page said.
