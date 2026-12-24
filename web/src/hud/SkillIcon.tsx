// A skill's icon that is lit up (a green glow) when someone who counts has the skill, and dimmed when not: a project's
// skills at NERON's core, and the skill a merchant's deal asks for. The look is `.skill-icon` in styles/primitives.css.
// It says nothing about the state by itself: `alt`, or the button around it, has to.

import type { ComponentProps } from "react";
import { skillIcon } from "../art/assets.ts";

/** Other props go to the image, so it can be a tooltip's trigger (Hint). */
export function SkillIcon({ skill, lit, alt, ...props }: { skill: string; lit: boolean; alt: string } & Omit<ComponentProps<"img">, "src" | "alt" | "className">) {
  return <img {...props} className="skill-icon" data-lit={lit ? "" : undefined} src={skillIcon(skill)} alt={alt} />;
}
