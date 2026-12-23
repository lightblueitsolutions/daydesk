import Link from "next/link";
import type { ComponentProps } from "react";
import { Icon, type IconName } from "./icon";

type Look = { look?: "main" | "quiet" | "danger"; small?: boolean; icon?: IconName; on?: boolean };

const looks = { main: "pri", quiet: "ghost", danger: "danger" };

function classes({ look, small, on, iconOnly }: Look & { iconOnly: boolean }) {
  return ["btn", look && looks[look], small && "sm", on && "on", iconOnly && "icon"].filter(Boolean).join(" ");
}

export function Button({
  look,
  small,
  on,
  icon,
  children,
  ...rest
}: Look & Omit<ComponentProps<"button">, "className">) {
  return (
    <button type="button" className={classes({ look, small, on, iconOnly: !children })} {...rest}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function ButtonLink({
  look,
  small,
  on,
  icon,
  children,
  ...rest
}: Look & Omit<ComponentProps<typeof Link>, "className">) {
  return (
    <Link className={classes({ look, small, on, iconOnly: !children })} {...rest}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </Link>
  );
}
