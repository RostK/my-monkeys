import { tokens } from "../../styles/tokens.js";
import { greetingMessage } from "./greeting.js";

/** The greeting at the top of every page (a Server Component). */
export function GreetingBanner() {
  return (
    <section
      className="greeting-banner"
      style={{ color: `var(${tokens.textPrimary})`, padding: `var(${tokens.spaceMd})` }}
    >
      {greetingMessage()}
    </section>
  );
}
