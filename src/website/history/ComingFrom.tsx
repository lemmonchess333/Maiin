/* A phone draws the rows as cards, and Safari then stops calling them a
   table: the roles say it again. */
/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */
import { useId, useState } from "react";
import { APPS, IMPORTS, type OtherApp } from "@/website/history/files";

/** Pick the app you're leaving, and the table marks the file to bring. */
export default function ComingFrom() {
  const name = useId();
  const [app, setApp] = useState<OtherApp>("Strava");
  return (
    <section
      className="site-white site-section"
      aria-labelledby="coming-from-title"
    >
      <div className="site-container">
        <fieldset className="from-apps">
          <legend id="coming-from-title" className="site-h2">
            Which app are you coming from?
          </legend>
          <div>
            {APPS.map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name={name}
                  value={option}
                  checked={option === app}
                  onChange={() => setApp(option)}
                />
                {option}
              </label>
            ))}
          </div>
        </fieldset>
        <table className="from-table" role="table">
          <caption className="sr-only">
            What Tropos reads, from which apps, and the file each gives you
          </caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                What
              </th>
              <th scope="col" role="columnheader">
                From
              </th>
              <th scope="col" role="columnheader">
                The file
              </th>
              <th scope="col" role="columnheader">
                Under Import, tap
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {IMPORTS.map((one) => {
              const on = one.apps.some((its) => its === app);
              return (
                <tr role="row" key={one.what} data-on={on || undefined}>
                  <th scope="row" role="rowheader">
                    {one.what}
                  </th>
                  <td role="cell">{one.others}</td>
                  <td role="cell">
                    <b>{one.file}</b>
                    <span>{one.note}</span>
                  </td>
                  <td role="cell">{one.row}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-6 max-w-[44em] text-muted-foreground">
          These are files you export and choose. Tropos isn’t connected to the
          other apps, and never asks for your password to one.
        </p>
      </div>
    </section>
  );
}
