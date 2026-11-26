import AuthGate from "./features/AuthGate";
import "./features/pharmacy-desk.css";
import "./features/pharmacy-extra.css";
import "./features/pharmacy-report.css";
import "./features/pharmacy-trend.css";
import "./features/auth.css";

export default function App() {
  return <AuthGate />;
}
