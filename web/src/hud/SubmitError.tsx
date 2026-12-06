// A form's inline "Not sent." line (#589): why its last submission failed (reliableSubmit.ts). Nothing otherwise.

import { failureText, type SubmitFailure } from "../reliableSubmit.ts";

export function SubmitError({ failure }: { failure: SubmitFailure | null }) {
  if (!failure) return null;
  return (
    <p className="form-error" role="alert">
      {failureText(failure)}
    </p>
  );
}
