import { CookingPot } from "lucide-react";
import { ReactNode } from "react";
import { Link } from "react-router";
import { useStore } from "../lib/store";

function Frame({ children }: { children: ReactNode }) {
  const user = useStore((s) => s.user);
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-ink"><CookingPot size={17} /></span>
            MessMate
          </Link>
          <nav className="ml-4 hidden gap-4 text-sm text-muted md:flex">
            {[["features", "Features"], ["how", "How it works"], ["faq", "FAQ"], ["about", "About"]].map(([id, label]) => (
              <a key={id} href={`/#${id}`} className="hover:text-ink">{label}</a>
            ))}
          </nav>
          <div className="ml-auto flex gap-2">
            {user ? <Link className="btn btn-primary" to="/app">Open app</Link> : (
              <>
                <Link className="btn" to="/login">Sign in</Link>
                <Link className="btn btn-primary" to="/register">Create account</Link>
              </>
            )}
          </div>
        </div>
      </header>
      {children}
      <footer className="border-t border-line py-6">
        <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-3 px-4 text-sm text-muted">
          <span>MessMate · Dhaka, Bangladesh</span>
          <span className="flex gap-4"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></span>
        </div>
      </footer>
    </div>
  );
}

const features = [
  ["Meal sheet", "Day by day, member by member, with half meals. The manager fills it; everyone can see it."],
  ["Bazar with receipts of who and when", "Members add their own shopping. After 48 hours only the manager can change it."],
  ["Deposits that cannot be quietly edited", "Every taka is a ledger entry. Mistakes are reversed, and the reversal stays visible."],
  ["Rent, utility and Bua bills", "Kept apart from the meal rate, split equally or however your house agrees."],
  ["Month close", "Balances and cash carry to the next month, and the manager role passes on with them."],
  ["One mess, one private space", "Each house sees only its own records."],
];

export const Landing = () => (
  <Frame>
    <main>
      <section className="mx-auto max-w-5xl px-4 py-16 md:py-24">
        <h1 className="max-w-2xl text-3xl leading-tight font-semibold tracking-tight md:text-5xl">The mess accounts everyone can check for themselves.</h1>
        <p className="mt-4 max-w-xl text-base text-muted">
          Meals, bazar, deposits, rent and bills for bachelor houses and messes in Bangladesh. The meal rate and every balance are worked out for you, the same way your spreadsheet did.
        </p>
        <div className="mt-7 flex gap-3">
          <Link to="/register" className="btn btn-primary px-5">Start your mess</Link>
          <Link to="/login" className="btn px-5">Sign in</Link>
        </div>
      </section>

      <section id="features" className="border-y border-line bg-surface">
        <dl className="mx-auto grid max-w-5xl gap-x-10 gap-y-8 px-4 py-12 md:grid-cols-2">
          {features.map(([title, text]) => (
            <div key={title} className="border-l-2 border-primary pl-4">
              <dt className="font-semibold">{title}</dt>
              <dd className="mt-1 text-sm text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="how" className="mx-auto max-w-5xl px-4 py-12">
        <h2 className="text-xl font-semibold">How it works</h2>
        <ol className="mt-4 space-y-3 text-sm">
          {["Create a mess and share the join code with your housemates.", "The manager records meals, deposits and bills; members add bazar.", "At month end the manager reviews, closes the month and hands over."].map((step, i) => (
            <li key={step} className="flex gap-3"><span className="num grid size-6 shrink-0 place-items-center rounded bg-accent-soft font-semibold text-primary">{i + 1}</span>{step}</li>
          ))}
        </ol>
      </section>

      <section id="faq" className="mx-auto max-w-5xl px-4 pb-12">
        <h2 className="text-xl font-semibold">Questions</h2>
        {[
          ["Does every member need an account?", "No. A manager can keep records for someone by name, and they can claim that profile later with an invitation."],
          ["Does MessMate move money?", "No. It records payments made by cash, bKash, Nagad or bank. It never holds or transfers money."],
          ["What happens to an old month?", "A closed month is frozen exactly as it was finalised. Reopening it needs a reason and is logged."],
        ].map(([q, a]) => (
          <details key={q} className="border-b border-line py-3">
            <summary className="cursor-pointer text-sm font-medium">{q}</summary>
            <p className="mt-2 text-sm text-muted">{a}</p>
          </details>
        ))}
      </section>

      <section id="about" className="mx-auto max-w-5xl px-4 pb-14">
        <h2 className="text-xl font-semibold">About and contact</h2>
        <p className="mt-2 max-w-xl text-sm text-muted">
          MessMate grew out of a real house spreadsheet. For help or account questions, contact the person who runs this installation.
        </p>
      </section>
    </main>
  </Frame>
);

const Text = ({ title, items }: { title: string; items: [string, string][] }) => (
  <Frame>
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-warning">Draft text. Have it reviewed before opening the service to the public.</p>
      {items.map(([h, body]) => (
        <section key={h} className="mt-6">
          <h2 className="font-semibold">{h}</h2>
          <p className="mt-1 text-sm text-muted">{body}</p>
        </section>
      ))}
    </main>
  </Frame>
);

export const Privacy = () => (
  <Text
    title="Privacy Policy"
    items={[
      ["What is stored", "Your name, email, optional phone number, and the records you and your mess enter."],
      ["Who can see it", "Members of the same mess see its records. The platform administrator can access and change records to run and support the service; those changes appear in your activity log."],
      ["What is not done", "Data is not sold or used for advertising."],
      ["Your choices", "You can correct your profile, sign out other devices and leave a mess. Financial history stays with the mess so its accounts remain correct."],
    ]}
  />
);
export const Terms = () => (
  <Text
    title="Terms and Conditions"
    items={[
      ["Use", "Use MessMate to keep honest records for a mess or house you belong to."],
      ["Records", "Entries are made by members and managers. MessMate calculates from what is entered and does not verify payments."],
      ["Accounts", "Keep your password private. Accounts or messes that abuse the service may be suspended."],
    ]}
  />
);
