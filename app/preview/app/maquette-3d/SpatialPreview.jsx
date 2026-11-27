"use client";

import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState } from "react";

const Building = dynamic(() => import("./Architecture"), {
  ssr: false,
  loading: () => <p role="status">Chargement de la scène 3D…</p>,
});

class SceneError extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error("La scène 3D est indisponible.", error); }
  render() {
    return this.state.failed ? <p role="alert">La scène 3D est indisponible. Utilisez la vue illustrée ou le plan.</p> : this.props.children;
  }
}

export default function SpatialPreview({ selected, onSelect }) {
  const [available, setAvailable] = useState(null);
  const [resetVersion, setResetVersion] = useState(0);
  const [zoomCommand, setZoomCommand] = useState({ direction: 0 });
  const labelRefs = useRef({});
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const context = document.createElement("canvas").getContext("webgl2");
        setAvailable(Boolean(context));
        context?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch (error) {
        console.error("Vérification WebGL impossible.", error);
        setAvailable(false);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div className="hybrid-3d">
    {available === null ? <p role="status">Vérification de la compatibilité 3D…</p>
      : !available ? <p role="status">WebGL 2 indisponible. Utilisez la vue illustrée ou le plan.</p>
        : <SceneError><Building selected={selected} onSelect={onSelect} onUnavailable={() => setAvailable(false)}
          resetVersion={resetVersion} zoomCommand={zoomCommand} labelRefs={labelRefs} /></SceneError>}
    <div className="hybrid-3d-controls" aria-label="Commandes de la scène 3D">
      <button type="button" onClick={() => setZoomCommand({ direction: .8 })} aria-label="Zoom avant">+</button>
      <button type="button" onClick={() => setZoomCommand({ direction: 1.25 })} aria-label="Zoom arrière">−</button>
      <button type="button" onClick={() => setResetVersion((value) => value + 1)}>Vue générale</button>
    </div>
  </div>;
}
