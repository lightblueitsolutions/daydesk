"use client";

/** Buttons that choose what a list shows. One is always on. */
export function Chips<Value extends string>(props: {
  label: string;
  options: readonly (readonly [Value, string])[];
  chosen: Value;
  choose: (value: Value) => void;
}) {
  return (
    <div className="row" role="group" aria-label={props.label}>
      {props.options.map(([value, words]) => (
        <button
          key={value}
          type="button"
          className={value === props.chosen ? "chip on" : "chip"}
          aria-pressed={value === props.chosen}
          onClick={() => props.choose(value)}
        >
          {words}
        </button>
      ))}
    </div>
  );
}
