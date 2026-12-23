"use client";

type Props<Value extends string> = {
  label: string;
  options: readonly (readonly [Value, string])[];
  chosen: Value;
  choose: (value: Value) => void;
};

type Choice<Value extends string> = Omit<Props<Value>, "chosen"> & { chosen: Value | undefined };

const buttons = <Value extends string>({ options, chosen, choose }: Choice<Value>, chip = "") =>
  options.map(([value, words]) => (
    <button
      key={value}
      type="button"
      className={[chip, value === chosen && "on"].filter(Boolean).join(" ") || undefined}
      aria-pressed={value === chosen}
      onClick={() => choose(value)}
    >
      {words}
    </button>
  ));

/** Buttons that choose what a list shows. One is always on. */
export const Chips = <Value extends string>(props: Props<Value>) => (
  <div className="row" role="group" aria-label={props.label}>
    {buttons(props, "chip")}
  </div>
);

/** Joined buttons at the top of a page. None is on while something else beside them is chosen. */
export const Segments = <Value extends string>(props: Choice<Value>) => (
  <div className="seg" role="group" aria-label={props.label}>
    {buttons(props)}
  </div>
);
