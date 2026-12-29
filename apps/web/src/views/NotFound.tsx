import { Link } from 'react-router';
import { PageHead } from '../components/PageHead.tsx';

export function NotFound() {
  return (
    <main id="main" className="container main">
      <PageHead title="Nothing in this orbit" lead="There is no page at this address." />
      <p>
        <Link className="btn btn--primary" to="/">
          Back to the globe
        </Link>
      </p>
    </main>
  );
}
