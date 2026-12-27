import { useLocation, useNavigate } from "react-router-dom";
import BackButton from "@/components/ui/BackButton";

/**
 * The legal and support pages' Back. Someone who opened the page from the
 * App Store listing or a link has nothing behind it in this tab, so Back
 * goes to the front page ("/": the welcome in the app, the App Store page
 * on troposfit.com); otherwise it goes back. React Router names the first
 * entry it saw "default".
 */
export default function LegalBack() {
  const navigate = useNavigate();
  const { key } = useLocation();
  return key === "default" ? (
    <BackButton to="/" />
  ) : (
    <BackButton onClick={() => navigate(-1)} />
  );
}
