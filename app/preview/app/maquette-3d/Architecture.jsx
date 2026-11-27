"use client";

import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BUILDING, DOORS, DOOR_WIDTH, HALL_GLASS_SEGMENTS, SOUTH_ENTRY_WIDTH, ZONES } from "./layout.mjs";

const geometry = {
  box: new THREE.BoxGeometry(1, 1, 1),
  rounded: new RoundedBoxGeometry(1, 1, 1, 2, .08),
  cylinder: new THREE.CylinderGeometry(.5, .5, 1, 16),
  sphere: new THREE.SphereGeometry(.5, 12, 8),
  plane: new THREE.PlaneGeometry(1, 1),
  ring: new THREE.TorusGeometry(.5, .012, 6, 48),
};
const portraits = ["alex.jpg", "lina.jpg", "marcus.jpg", "elena.jpg", "yanis.jpg", "Jarvis.jpg"];

function texture(kind) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Impossible de créer les textures de la maquette.");
  c.fillStyle = kind === "wood" ? "#513c31" : "#374253";
  c.fillRect(0, 0, 256, 256);
  if (kind === "wood") {
    for (let i = 0; i < 50; i++) {
      c.strokeStyle = i % 3 ? "rgba(25,15,12,.16)" : "rgba(210,158,105,.12)";
      c.lineWidth = i % 4 === 0 ? 2 : 1;
      c.beginPath();
      c.moveTo((i * 43) % 256, 0);
      c.bezierCurveTo((i * 43 + 8) % 256, 80, (i * 43 - 5) % 256, 180, (i * 43 + 3) % 256, 256);
      c.stroke();
    }
  } else {
    c.strokeStyle = "rgba(195,204,217,.12)";
    c.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 256); c.moveTo(0, i); c.lineTo(256, i); c.stroke();
    }
    for (let i = 0; i < 90; i++) {
      c.fillStyle = i % 2 ? "rgba(220,225,230,.04)" : "rgba(0,0,0,.08)";
      c.fillRect((i * 53) % 256, (i * 89) % 256, 2, 1);
    }
  }
  const result = new THREE.CanvasTexture(canvas);
  result.colorSpace = THREE.SRGBColorSpace;
  result.wrapS = result.wrapT = THREE.RepeatWrapping;
  if (kind === "stone") result.repeat.set(4, 4);
  result.anisotropy = 1;
  return result;
}

function shadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Impossible de créer les ombres de la maquette.");
  const gradient = c.createRadialGradient(64, 64, 4, 64, 64, 64);
  gradient.addColorStop(0, "rgba(0,0,0,.42)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = gradient;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function screenTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 256;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Impossible de créer les écrans de la maquette.");
  c.fillStyle = "#19102f"; c.fillRect(0, 0, 512, 256);
  c.strokeStyle = "rgba(201,156,255,.15)"; c.lineWidth = 1;
  for (let x = 24; x < 512; x += 32) { c.beginPath(); c.moveTo(x, 20); c.lineTo(x, 236); c.stroke(); }
  for (let y = 20; y < 256; y += 32) { c.beginPath(); c.moveTo(20, y); c.lineTo(492, y); c.stroke(); }
  c.strokeStyle = "#cda4ff"; c.lineWidth = 3;
  c.strokeRect(16, 16, 480, 224);
  c.strokeStyle = "#ac70e7"; c.lineWidth = 2;
  c.beginPath(); c.arc(256, 128, 58, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.moveTo(40, 128); c.lineTo(160, 128); c.moveTo(352, 128); c.lineTo(472, 128); c.stroke();
  const result = new THREE.CanvasTexture(canvas);
  result.colorSpace = THREE.SRGBColorSpace;
  return result;
}

function createLabel(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 128;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Impossible de créer les étiquettes de la maquette.");
  c.fillStyle = "#e7d2a4"; c.font = "600 34px Arial";
  c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(text, 256, 64, 490);
  const result = new THREE.CanvasTexture(canvas);
  result.colorSpace = THREE.SRGBColorSpace;
  return result;
}

function useMaterials(images) {
  const resources = useMemo(() => {
    const stone = texture("stone");
    const wood = texture("wood");
    const shadow = shadowTexture();
    const screen = screenTexture();
    const labels = Object.fromEntries([...ZONES.map((z) => z.label.toUpperCase()), "OSR-AI", "ACCUEIL", "VALIDATION HUMAINE"].map((label) => [label, createLabel(label)]));
    const mat = {
      stone: new THREE.MeshStandardMaterial({ map: stone, color: "#b1bac9", metalness: .12, roughness: .48 }),
      wood: new THREE.MeshStandardMaterial({ map: wood, color: "#a38671", roughness: .62 }),
      foundation: new THREE.MeshStandardMaterial({ color: "#101726", metalness: .55, roughness: .38 }),
      wall: new THREE.MeshStandardMaterial({ color: "#343044", metalness: .22, roughness: .62 }),
      metal: new THREE.MeshStandardMaterial({ color: "#222938", metalness: .78, roughness: .32 }),
      gold: new THREE.MeshStandardMaterial({ color: "#c5a873", metalness: .8, roughness: .28 }),
      ivory: new THREE.MeshStandardMaterial({ color: "#d1c9b9", roughness: .75 }),
      leather: new THREE.MeshStandardMaterial({ color: "#242733", roughness: .6 }),
      glass: new THREE.MeshStandardMaterial({ color: "#afc8d8", transparent: true, opacity: .20, metalness: .16, roughness: .14, depthWrite: false, side: THREE.DoubleSide }),
      screen: new THREE.MeshStandardMaterial({ map: screen, color: "#e5d6ff", emissive: "#6d419b", emissiveIntensity: .8, roughness: .4 }),
      shadow: new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }),
      light: new THREE.MeshStandardMaterial({ color: "#f0d7a4", emissive: "#e5aa54", emissiveIntensity: .75 }),
      accent: new THREE.MeshStandardMaterial({ color: "#b79bdb", emissive: "#7960a3", emissiveIntensity: .65 }),
      hologram: new THREE.MeshBasicMaterial({ color: "#a16ef5", transparent: true, opacity: .14, depthWrite: false, side: THREE.DoubleSide }),
      book: new THREE.MeshStandardMaterial({ color: "#a98b69", roughness: .8 }),
      rug: new THREE.MeshStandardMaterial({ color: "#302b43", roughness: 1 }),
      leaves: new THREE.MeshStandardMaterial({ color: "#486651", roughness: .9 }),
    };
    const labelMaterials = Object.fromEntries(Object.entries(labels).map(([name, map]) => [name, new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false })]));
    const photos = images.map((image) => {
      image.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map: image, side: THREE.DoubleSide });
    });
    return { stone, wood, shadow, screen, labels, mat, labelMaterials, photos };
  }, [images]);
  useEffect(() => () => {
    resources.stone.dispose(); resources.wood.dispose(); resources.shadow.dispose(); resources.screen.dispose();
    Object.values(resources.labels).forEach((value) => value.dispose());
    Object.values(resources.labelMaterials).forEach((value) => value.dispose());
    Object.values(resources.mat).forEach((value) => value.dispose());
    resources.photos.forEach((value) => value.dispose());
  }, [resources]);
  return resources;
}

function Box({ at, size, material, rounded = false, ...props }) {
  return <mesh position={at} scale={size} geometry={rounded ? geometry.rounded : geometry.box} material={material} {...props} />;
}
function Cylinder({ at, size, material }) {
  return <mesh position={at} scale={size} geometry={geometry.cylinder} material={material} />;
}
function Sign({ at, size, material, rotation }) {
  return <mesh position={at} scale={size} rotation={rotation} geometry={geometry.plane} material={material} />;
}

function Shadow({ at, size, m }) {
  return <Sign at={at} size={[size[0], size[1], 1]} rotation={[-Math.PI / 2, 0, 0]} material={m.shadow} />;
}

function Chair({ at, rotation = 0, m }) {
  return <group position={at} rotation={[0, rotation, 0]}>
    <Shadow at={[0, .145, 0]} size={[1.3, 1.3]} m={m} />
    <Cylinder at={[0, .28, 0]} size={[.09, .55, .09]} material={m.metal} />
    <Cylinder at={[0, .05, 0]} size={[.65, .05, .65]} material={m.metal} />
    <Box at={[0, .59, 0]} size={[.58, .12, .55]} material={m.leather} rounded />
    <Box at={[0, 1.02, -.25]} size={[.58, .82, .12]} material={m.leather} rounded />
    <Box at={[0, 1.42, -.25]} size={[.58, .025, .13]} material={m.gold} />
    {[-.33, .33].map((x) => <Box key={x} at={[x, .78, 0]} size={[.06, .06, .42]} material={m.metal} />)}
  </group>;
}

function Desk({ at, rotation = 0, m }) {
  return <group position={at} rotation={[0, rotation, 0]}>
    <Shadow at={[0, .145, 0]} size={[3, 2.2]} m={m} />
    <Box at={[0, .76, 0]} size={[1.8, .08, .85]} material={m.wood} rounded />
    <Box at={[0, .81, -.38]} size={[1.78, .025, .025]} material={m.gold} />
    <Box at={[0, .7, .42]} size={[1.8, .03, .025]} material={m.gold} />
    {[-.77, .77].map((x) => <Box key={x} at={[x, .36, 0]} size={[.08, .72, .72]} material={m.metal} />)}
    <Box at={[0, 1.19, -.22]} size={[.95, .53, .05]} material={m.metal} rounded />
    <Box at={[0, 1.19, -.185]} size={[.87, .45, .012]} material={m.screen} />
    <Box at={[0, .9, -.22]} size={[.05, .24, .08]} material={m.metal} />
    <Box at={[0, .81, .1]} size={[.6, .025, .22]} material={m.metal} />
    <Cylinder at={[.66, .84, .19]} size={[.13, .12, .13]} material={m.ivory} />
    <Box at={[-.66, .83, .12]} size={[.23, .035, .3]} material={m.ivory} />
    <Chair at={[0, 0, 1]} m={m} />
  </group>;
}

function Plant({ at, m }) {
  return <group position={at}>
    <Shadow at={[0, .145, 0]} size={[1.5, 1.5]} m={m} />
    <Cylinder at={[0, .25, 0]} size={[.5, .5, .5]} material={m.gold} />
    <Cylinder at={[0, .85, 0]} size={[.07, .8, .07]} material={m.wood} />
    {[[0, 1.25, 0], [.35, 1.1, 0], [-.3, 1.14, .1], [.05, 1.13, -.3]].map((p, i) =>
      <mesh key={i} position={p} scale={[.52, .66, .35]} geometry={geometry.sphere} material={m.leaves} />)}
  </group>;
}

function Bookshelf({ at, rotation = 0, m }) {
  return <group position={at} rotation={[0, rotation, 0]}>
    <Box at={[0, 1.35, 0]} size={[2.8, 2.7, .4]} material={m.wood} />
    <Box at={[0, 1.35, .22]} size={[2.6, 2.5, .025]} material={m.foundation} />
    {[.55, 1.15, 1.75, 2.35].map((y) => <group key={y}>
      <Box at={[0, y, .22]} size={[2.7, .045, .43]} material={m.gold} />
      {[-1, -.72, -.44, .1, .34, .58, .86].map((x, i) =>
        <Box key={x} at={[x, y + .22, .26]} size={[.17, .39 - (i % 3) * .045, .23]}
          material={i % 3 === 0 ? m.gold : i % 2 ? m.book : m.wall} />)}
    </group>)}
    <Box at={[0, 2.66, .22]} size={[2.75, .04, .05]} material={m.light} />
  </group>;
}

function LoungeChair({ at, rotation = 0, m }) {
  return <group position={at} rotation={[0, rotation, 0]}>
    <Shadow at={[0, .145, 0]} size={[2, 2]} m={m} />
    <Box at={[0, .35, 0]} size={[1.15, .55, 1.05]} material={m.leather} rounded />
    <Box at={[0, .78, -.43]} size={[1.15, .65, .25]} material={m.leather} rounded />
    {[-.5, .5].map((x) => <Box key={x} at={[x, .65, .02]} size={[.2, .38, 1]} material={m.wall} rounded />)}
    <Box at={[0, .2, .54]} size={[1, .035, .025]} material={m.gold} />
  </group>;
}

function Pendant({ at, m }) {
  return <group position={at}>
    <Cylinder at={[0, 3.05, 0]} size={[.025, .9, .025]} material={m.gold} />
    <Cylinder at={[0, 2.58, 0]} size={[.5, .14, .5]} material={m.metal} />
    <Cylinder at={[0, 2.49, 0]} size={[.42, .05, .42]} material={m.light} />
  </group>;
}

function Table({ at, size = [3.2, 1.5], m }) {
  return <group position={at}>
    <Shadow at={[0, .145, 0]} size={[size[0] + 1.4, size[1] + 1.4]} m={m} />
    <Box at={[0, .78, 0]} size={[size[0], .1, size[1]]} material={m.wood} rounded />
    <Box at={[0, .71, 0]} size={[size[0], .035, size[1]]} material={m.gold} />
    {[-size[0] / 2 + .3, size[0] / 2 - .3].map((x) => <Box key={x} at={[x, .36, 0]} size={[.09, .72, size[1] - .25]} material={m.metal} />)}
    <Box at={[0, .85, 0]} size={[.9, .025, .28]} material={m.metal} />
    <Box at={[0, .87, 0]} size={[.75, .02, .04]} material={m.light} />
  </group>;
}

function Conference({ m }) {
  return <>
    <Table at={[0, 0, -.2]} size={[4.2, 2.2]} m={m} />
    {[-1.4, 0, 1.4].map((x) => <group key={x}>
      <Chair at={[x, 0, -2.05]} rotation={Math.PI} m={m} />
      <Chair at={[x, 0, 1.65]} m={m} />
    </group>)}
  </>;
}

function RoomFurniture({ id, m, photos, labels }) {
  if (id === "agents") return <>
    {[-3.4, 0, 3.4].flatMap((x, col) => [-2.2, 1.8].map((z, row) =>
      <group key={`${x}:${z}`}>
        <Desk at={[x, 0, z]} m={m} />
        <Box at={[x, 1.9, z - .65]} size={[.72, .95, .04]} material={m.gold} />
        <Sign at={[x, 1.9, z - .62]} size={[.66, .88, 1]} material={photos[row * 3 + col]} />
      </group>))}
    <Plant at={[-5.1, 0, -3.8]} m={m} />
    <Pendant at={[-2, 0, 0]} m={m} /><Pendant at={[2, 0, 0]} m={m} />
  </>;
  if (id === "departments") return <>
    <Box at={[0, .13, 0]} size={[6.5, .01, 5.4]} material={m.rug} />
    <Conference m={m} />
    <Desk at={[-3.6, 0, -2.5]} m={m} /><Desk at={[3.6, 0, -2.5]} m={m} />
    <Plant at={[4.8, 0, 3.9]} m={m} />
    <Bookshelf at={[-5.45, 0, .4]} rotation={Math.PI / 2} m={m} />
    <Pendant at={[0, 0, 0]} m={m} />
  </>;
  if (id === "workspace") return <>
    {[-3, 0, 3].map((x) => <Desk key={x} at={[x, 0, -2]} m={m} />)}
    <Table at={[0, 0, 2]} size={[4, 1.2]} m={m} />
    <Chair at={[-1, 0, 3.3]} m={m} /><Chair at={[1, 0, 3.3]} m={m} />
    <Plant at={[-5, 0, 3.8]} m={m} />
    <Bookshelf at={[-5.45, 0, -.2]} rotation={Math.PI / 2} m={m} />
    <Pendant at={[0, 0, 2]} m={m} />
  </>;
  if (id === "analytics") return <>
    <Box at={[0, .13, 0]} size={[9, .01, 7]} material={m.rug} />
    <Box at={[0, 2.15, -4.75]} size={[8.6, 1.9, .15]} material={m.metal} />
    <Box at={[0, 2.15, -4.65]} size={[8.3, 1.62, .04]} material={m.screen} />
    <Box at={[0, 3.17, -4.64]} size={[8.6, .05, .06]} material={m.accent} />
    {[-3, 0, 3].map((x) => <Desk key={x} at={[x, 0, -1.5]} m={m} />)}
    <Table at={[0, 0, 2.4]} size={[3.5, 1.2]} m={m} />
    <Plant at={[5, 0, 3.6]} m={m} />
    <Pendant at={[0, 0, 2.4]} m={m} />
  </>;
  if (id === "settings") return <>
    {[-3.6, -1.2, 1.2, 3.6].map((x) => <group key={x}>
      <Box at={[x, 1.3, -3.6]} size={[1.5, 2.6, .75]} material={m.metal} />
      {[.55, .9, 1.25, 1.6, 1.95].map((y) => <Box key={y} at={[x, y, -3.2]} size={[1.25, .035, .02]} material={m.gold} />)}
    </group>)}
    <Desk at={[-1.8, 0, 1]} m={m} /><Desk at={[1.8, 0, 1]} m={m} />
    <Plant at={[5, 0, 3.7]} m={m} />
    <Pendant at={[0, 0, 1.8]} m={m} />
  </>;
  return <>
    <Box at={[0, .13, 0]} size={[7, .01, 5.8]} material={m.rug} />
    <Box at={[0, 2.15, -4.75]} size={[9, 1.95, .16]} material={m.metal} />
    <Box at={[0, 2.15, -4.64]} size={[8.7, 1.67, .04]} material={m.screen} />
    <Box at={[0, 3.19, -4.64]} size={[9, .05, .06]} material={m.accent} />
    <Conference m={m} />
    <Desk at={[-3.5, 0, 3]} rotation={Math.PI} m={m} />
    <Desk at={[3.5, 0, 3]} rotation={Math.PI} m={m} />
    <Pendant at={[0, 0, -.2]} m={m} />
    <Plant at={[-5, 0, 3.8]} m={m} />
    <Sign at={[3.5, 2.1, 4.65]} size={[3.4, .45, 1]} rotation={[0, Math.PI, 0]} material={labels["VALIDATION HUMAINE"]} />
  </>;
}

function Room({ zone, m, photos, labels, selected, onSelect }) {
  const select = (event) => { event.stopPropagation(); onSelect(zone.id); };
  return <group position={[zone.x, 0, zone.z]} onClick={select}
    onPointerOver={(event) => { event.stopPropagation(); document.body.style.cursor = "pointer"; }}
    onPointerOut={() => { document.body.style.cursor = ""; }}>
    <Box at={[0, .06, 0]} size={[zone.width, .12, zone.depth]} material={m.stone} />
    {[-5.88, 5.88].map((x) => <Box key={x} at={[x, .14, 0]} size={[.06, .025, 9.8]} material={selected ? m.accent : m.gold} />)}
    {[-4.88, 4.88].map((z) => <Box key={z} at={[0, .14, z]} size={[11.8, .025, .06]} material={selected ? m.accent : m.gold} />)}
    <Box at={[0, 2.9, -4.82]} size={[5.5, .45, .08]} material={m.foundation} />
    <Sign at={[0, 2.9, -4.75]} size={[5.3, .4, 1]} material={labels[zone.label.toUpperCase()]} />
    <RoomFurniture id={zone.id} m={m} photos={photos} labels={labels} />
  </group>;
}

function Controls({ resetVersion, zoomCommand, selected }) {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef(null);
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controlsRef.current = controls;
    controls.target.set(0, 0, 0);
    controls.minDistance = 35; controls.maxDistance = 100;
    controls.minPolarAngle = Math.PI / 6; controls.maxPolarAngle = Math.PI / 2.4;
    controls.enableDamping = false;
    controls.touches.ONE = THREE.TOUCH.ROTATE; controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    controls.addEventListener("change", invalidate); controls.update(); controls.saveState();
    return () => { controlsRef.current = null; controls.removeEventListener("change", invalidate); controls.dispose(); };
  }, [camera, gl, invalidate]);
  useEffect(() => { controlsRef.current?.reset(); }, [resetVersion]);
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (selected === "hall") {
      controls.reset();
    } else {
      const zone = ZONES.find((item) => item.id === selected);
      if (!zone) return;
      const offset = camera.position.clone().sub(controls.target).setLength(40);
      controls.target.set(zone.x, 0, zone.z);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }
    invalidate();
  }, [selected, camera, invalidate]);
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !zoomCommand.direction) return;
    const offset = camera.position.clone().sub(controls.target);
    const distance = THREE.MathUtils.clamp(offset.length() * zoomCommand.direction, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
    invalidate();
  }, [zoomCommand, camera, invalidate]);
  return null;
}

function FloatingLabels({ labelRefs }) {
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    for (const zone of ZONES) {
      const element = labelRefs.current[zone.id];
      if (!element) continue;
      point.set(zone.x, 3.8, zone.z).project(camera);
      element.style.setProperty("left", `${(point.x + 1) * 50}%`);
      element.style.setProperty("top", `${(1 - point.y) * 50}%`);
      element.style.setProperty("visibility", point.z < 1 && Math.abs(point.x) < 1 && Math.abs(point.y) < 1 ? "visible" : "hidden");
    }
  });
  return null;
}

function Architecture({ selected, onSelect }) {
  const images = useLoader(THREE.TextureLoader, portraits.map((name) => `/agents/${name}`));
  const { mat: m, photos, labelMaterials: labels } = useMaterials(images);
  const hall = ZONES.find((zone) => zone.id === "hall");
  return <group dispose={null}>
    <Box at={[0, -.35, 0]} size={[BUILDING.width, .7, BUILDING.depth]} material={m.foundation} />
    {[-15, 15].map((z) => <Box key={z} at={[0, -.35, z]} size={[36, .06, .08]} material={m.light} />)}
    {[-18, 18].map((x) => <Box key={x} at={[x, -.35, 0]} size={[.08, .06, 30]} material={m.accent} />)}
    <group onClick={(event) => { event.stopPropagation(); onSelect("hall"); }}>
      <Box at={[hall.x, .05, hall.z]} size={[hall.width, .1, hall.depth]} material={m.stone} />
      {[-5.85, 5.85].map((x) => <Box key={x} at={[x, .11, 0]} size={[.08, .025, 29.8]} material={selected === "hall" ? m.accent : m.gold} />)}
    </group>
    {ZONES.filter((zone) => zone.id !== "hall").map((zone) =>
      <Room key={zone.id} zone={zone} m={m} photos={photos} labels={labels} selected={selected === zone.id} onSelect={onSelect} />)}
    <Box at={[0, 1.55, -15]} size={[36, 3.1, .16]} material={m.wall} />
    {[-17.5, -12, -6.5, 6.5, 12, 17.5].map((x) =>
      <group key={x}>
        <Box at={[x, 1.55, -14.86]} size={[.16, 3.05, .14]} material={m.metal} />
        <Box at={[x + .12, 1.55, -14.76]} size={[.035, 2.8, .03]} material={m.light} />
      </group>)}
    <Box at={[0, 3.13, -15]} size={[36, .12, .27]} material={m.gold} />
    {[-18, 18].map((x) => <group key={x}>
      <Box at={[x, 1.55, 0]} size={[.12, 3.1, 30]} material={m.glass} />
      {[-15, -10, -5, 0, 5, 10, 15].map((z) => <Box key={z} at={[x, 1.55, z]} size={[.12, 3.1, .1]} material={m.metal} />)}
      <Box at={[x, 3.15, 0]} size={[.16, .1, 30]} material={m.gold} />
    </group>)}
    {[-5, 5].flatMap((z) => [-12, 12].map((x) => <group key={`${x}:${z}`}>
      <Box at={[x, 1.5, z]} size={[12, 3, .32]} material={m.wall} />
      <Box at={[x, 3.05, z]} size={[12, .1, .34]} material={m.gold} />
      <Box at={[x, 2.85, z + .08]} size={[11.7, .04, .04]} material={m.light} />
    </group>))}
    {[-6, 6].map((x) => <group key={x}>
      {HALL_GLASS_SEGMENTS.map(([start, end]) => <Box key={start} at={[x, 1.5, (start + end) / 2]}
        size={[.08, 3, end - start]} material={m.glass} />)}
      {[-15, -11, -9, -5, -1, 1, 5, 9, 11, 15].map((z) =>
        <Box key={z} at={[x, 1.5, z]} size={[.12, 3, .1]} material={m.metal} />)}
      <Box at={[x, 3.05, 0]} size={[.15, .09, 30]} material={m.gold} />
      {DOORS.map((z) => <Box key={z} at={[x, 2.8, z]} size={[.12, .4, DOOR_WIDTH]} material={m.metal} />)}
    </group>)}
    {[-12, 12].map((x) => <group key={x}>
      <Box at={[x, 1.55, 15]} size={[8, 3.1, .1]} material={m.glass} />
      {[-4, 0, 4].map((dx) => <Box key={dx} at={[x + dx, 1.55, 15]} size={[.1, 3.1, .12]} material={m.metal} />)}
    </group>)}
    {[-17, -7, -4, 4, 7, 17].map((x) => <Box key={x} at={[x, 1.55, 15]}
      size={[Math.abs(x) === 4 ? 4 : 2, 3.1, .12]} material={m.wall} />)}
    {[-1, 1].map((side) => <Box key={side} at={[side * SOUTH_ENTRY_WIDTH / 4, 1.3, 15]}
      size={[SOUTH_ENTRY_WIDTH / 2 - .05, 2.6, .08]} material={m.glass} />)}
    <Box at={[0, 2.85, 15]} size={[SOUTH_ENTRY_WIDTH, .5, .12]} material={m.gold} />
    <Box at={[0, 3.2, 15]} size={[36, .12, .15]} material={m.gold} />
    <Box at={[0, .55, 9.5]} size={[5, 1.1, 1.2]} material={m.wood} />
    <Box at={[0, 1.12, 9.5]} size={[5.1, .07, 1.3]} material={m.gold} />
    <Sign at={[0, .65, 10.12]} size={[3, .5, 1]} material={labels.ACCUEIL} />
    <Cylinder at={[0, .25, -4.5]} size={[3.1, .5, 3.1]} material={m.foundation} />
    <Cylinder at={[0, .53, -4.5]} size={[3.2, .08, 3.2]} material={m.gold} />
    <Cylinder at={[0, .6, -4.5]} size={[2.8, .08, 2.8]} material={m.accent} />
    <Cylinder at={[0, 1.7, -4.5]} size={[2.5, 2.15, 2.5]} material={m.hologram} />
    {[.68, 2.75].map((y) => <mesh key={y} position={[0, y, -4.5]} rotation={[-Math.PI / 2, 0, 0]}
      scale={[2.5, 2.5, 2.5]} geometry={geometry.ring} material={m.accent} />)}
    <Box at={[0, 2.2, -5.7]} size={[3.8, 2, .16]} material={m.foundation} />
    <Sign at={[0, 2.25, -5.59]} size={[3.6, 1, 1]} material={labels["OSR-AI"]} />
    <Plant at={[-4.8, 0, 12.5]} m={m} /><Plant at={[4.8, 0, 12.5]} m={m} />
    <Plant at={[-4.8, 0, -13]} m={m} /><Plant at={[4.8, 0, -13]} m={m} />
    <LoungeChair at={[-4.3, 0, 4]} rotation={Math.PI / 2} m={m} />
    <LoungeChair at={[4.3, 0, 4]} rotation={-Math.PI / 2} m={m} />
    <Box at={[0, 3.6, 14.85]} size={[5.2, .9, .35]} material={m.foundation} />
    <Sign at={[0, 3.6, 15.05]} size={[4.8, .75, 1]} material={labels["OSR-AI"]} />
  </group>;
}

function ContextWatcher({ onUnavailable }) {
  const { gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event) => { event.preventDefault(); onUnavailable(); };
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [gl, onUnavailable]);
  return null;
}

function CameraFraming() {
  const { camera, size, invalidate } = useThree();
  useEffect(() => {
    if (!size.width || !size.height) return;
    const aspect = size.width / size.height;
    const tangent = Math.tan(THREE.MathUtils.degToRad(31 / 2)) * Math.max(1, 1.35 / aspect);
    camera.setFocalLength(camera.getFilmHeight() / (2 * tangent));
    invalidate();
  }, [camera, size, invalidate]);
  return null;
}

export default function Building({ selected, onSelect, onUnavailable, resetVersion, zoomCommand, labelRefs }) {
  return <Canvas className="demo-canvas" frameloop="demand" dpr={1}
    camera={{ position: [42, 49, 52], fov: 31, near: .1, far: 180 }}
    gl={{ antialias: false, powerPreference: "low-power" }}
    onCreated={({ gl }) => gl.setClearColor("#080d1b")}>
    <ambientLight intensity={1.5} />
    <directionalLight position={[15, 30, 20]} intensity={2.2} color="#ffedce" />
    <directionalLight position={[-20, 15, -12]} intensity={.8} color="#b4a1db" />
    <Suspense fallback={null}><Architecture selected={selected} onSelect={onSelect} /></Suspense>
    <Controls resetVersion={resetVersion} zoomCommand={zoomCommand} selected={selected} />
    <CameraFraming />
    <FloatingLabels labelRefs={labelRefs} />
    <ContextWatcher onUnavailable={onUnavailable} />
  </Canvas>;
}
