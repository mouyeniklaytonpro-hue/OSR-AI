import Home from "../../src/app/page";

export default function PreviewPage() {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("La prévisualisation est réservée au développement.");
  }
  return <Home preview />;
}
