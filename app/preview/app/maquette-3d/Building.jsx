"use client";

import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const rooms = [
  { id: "overview", label: "VUE D’ENSEMBLE", position: [-5.2, 0, -6.1], kind: "overview" },
  { id: "agents", label: "AGENTS IA", position: [5.2, 0, -6.1], kind: "agents" },
  { id: "departments", label: "DÉPARTEMENTS", position: [-5.2, 0, 0], kind: "departments" },
  { id: "workspace", label: "ESPACE DE TRAVAIL", position: [5.2, 0, 0], kind: "workspace" },
  { id: "analytics", label: "ANALYTICS", position: [-5.2, 0, 6.1], kind: "analytics" },
  { id: "settings", label: "PARAMÈTRES", position: [5.2, 0, 6.1], kind: "settings" },
];
const portraits = ["alex.jpg", "elena.jpg", "marcus.jpg", "lina.jpg", "yanis.jpg", "Jarvis.jpg"];

function Controls() {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.target.set(0, 0, 0);
    controls.minDistance = 17;
    controls.maxDistance = 42;
    controls.minPolarAngle = Math.PI / 5;
    controls.maxPolarAngle = Math.PI / 2.45;
    controls.enableDamping = false;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    controls.addEventListener("change", invalidate);
    controls.update();
    return () => { controls.removeEventListener("change", invalidate); controls.dispose(); };
  }, [camera, gl, invalidate]);
  return null;
}

function labelTexture(text, gold = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Impossible de créer les étiquettes de la scène.");
  ctx.fillStyle = gold ? "#dfc88e" : "#f2eee5";
  ctx.font = "600 34px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 64, 490);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function Model({ selected, onSelect }) {
  const images = useLoader(THREE.TextureLoader, portraits.map((name) => `/agents/${name}`));
  const resources = useMemo(() => {
    const geometries = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
      plane: new THREE.PlaneGeometry(1, 1),
    };
    const materials = {
      foundation: new THREE.MeshStandardMaterial({ color: "#070d1d", metalness: 0.7, roughness: 0.35 }),
      floor: new THREE.MeshStandardMaterial({ color: "#19294b", metalness: 0.45, roughness: 0.42 }),
      wall: new THREE.MeshStandardMaterial({ color: "#12213d", metalness: 0.42, roughness: 0.48 }),
      gold: new THREE.MeshStandardMaterial({ color: "#c5a56b", metalness: 0.8, roughness: 0.25 }),
      ivory: new THREE.MeshStandardMaterial({ color: "#d8d1c5", metalness: 0.25, roughness: 0.45 }),
      glass: new THREE.MeshStandardMaterial({ color: "#7894b9", metalness: 0.35, roughness: 0.2, transparent: true, opacity: 0.28, depthWrite: false }),
      screen: new THREE.MeshStandardMaterial({ color: "#28395f", emissive: "#685093", emissiveIntensity: 0.45, metalness: 0.25, roughness: 0.35 }),
      light: new THREE.MeshStandardMaterial({ color: "#e5c992", emissive: "#d7a65a", emissiveIntensity: 0.65 }),
      selected: new THREE.MeshStandardMaterial({ color: "#b79bda", emissive: "#8060b3", emissiveIntensity: 0.55, metalness: 0.45, roughness: 0.3 }),
    };
    const labels = Object.fromEntries([...rooms.map((r) => r.label), "OSR-AI", "CENTRE DE COMMANDE"].map((text) => [text, labelTexture(text, text === "OSR-AI")]));
    const labelMaterials = Object.fromEntries(Object.entries(labels).map(([text, texture]) => [text, new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide })]));
    const photoMaterials = images.map((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
    });
    return { geometries, materials, labels, labelMaterials, photoMaterials };
  }, [images]);

  useEffect(() => () => {
    Object.values(resources.geometries).forEach((item) => item.dispose());
    Object.values(resources.materials).forEach((item) => item.dispose());
    Object.values(resources.labels).forEach((item) => item.dispose());
    Object.values(resources.labelMaterials).forEach((item) => item.dispose());
    resources.photoMaterials.forEach((item) => item.dispose());
  }, [resources]);

  const { geometries: g, materials: m } = resources;
  const box = (position, scale, material, extra = {}) => <mesh position={position} scale={scale} geometry={g.box} material={material} {...extra} />;
  const cylinder = (position, scale, material) => <mesh position={position} scale={scale} geometry={g.cylinder} material={material} />;
  const sign = (text, position, scale, rotation = [0, 0, 0]) =>
    <mesh position={position} scale={scale} rotation={rotation} geometry={g.plane} material={resources.labelMaterials[text]} />;
  const desk = (x, z, turn = 0) => <group position={[x, 0, z]} rotation={[0, turn, 0]}>
    {box([0, 0.88, 0], [1.8, 0.12, 0.8], m.gold)}
    {box([-.72, .43, 0], [.08, .85, .68], m.wall)}
    {box([.72, .43, 0], [.08, .85, .68], m.wall)}
    {box([0, 1.36, -.23], [1, .58, .08], m.screen)}
    {box([0, 1.03, -.2], [.09, .24, .08], m.gold)}
    {box([0, .48, .85], [.66, .12, .65], m.ivory)}
    {box([0, .82, 1.12], [.66, .7, .12], m.wall)}
    {cylinder([0, .24, .85], [.08, .48, .08], m.gold)}
  </group>;

  return <group>
    {box([0, -.45, 0], [16.4, .75, 20.2], m.foundation)}
    {box([0, -.05, 0], [16.2, .08, 20], m.gold)}
    {box([0, 0, 0], [3.8, .13, 19.8], m.floor)}
    {box([0, .1, 0], [.08, .08, 19.7], m.gold)}
    {box([0, .28, 0], [3.2, .5, 2.4], m.wall)}
    {box([0, .56, 0], [3, .06, 2.2], m.gold)}
    {cylinder([0, .95, 0], [1.1, .8, 1.1], m.foundation)}
    {cylinder([0, 1.37, 0], [1.15, .06, 1.15], m.gold)}
    {box([0, 2.35, -1.65], [3.1, 3.2, .12], m.wall)}
    {box([0, 2.35, -1.56], [2.65, 1.2, .05], m.foundation)}
    {sign("OSR-AI", [0, 2.42, -1.52], [2.5, .65, 1])}
    {sign("CENTRE DE COMMANDE", [0, 1.92, -1.5], [2.3, .35, 1])}
    {[-8, -4, 4, 8].map((z) => <group key={z}>
      {box([-1.65, .08, z], [.65, .05, .06], m.light)}
      {box([1.65, .08, z], [.65, .05, .06], m.light)}
    </group>)}
    {rooms.map((room) => <group key={room.id} position={room.position}>
      {box([0, .04, 0], [5.8, .16, 5.8], m.floor, {
        onClick: (event) => { event.stopPropagation(); onSelect(room.id); },
        onPointerOver: (event) => { event.stopPropagation(); document.body.style.cursor = "pointer"; },
        onPointerOut: () => { document.body.style.cursor = ""; },
      })}
      {box([0, .14, -2.85], [5.8, .08, .08], room.id === selected ? m.selected : m.gold)}
      {box([0, .14, 2.85], [5.8, .08, .08], room.id === selected ? m.selected : m.gold)}
      {box([-2.85, .14, 0], [.08, .08, 5.8], room.id === selected ? m.selected : m.gold)}
      {box([2.85, .14, 0], [.08, .08, 5.8], room.id === selected ? m.selected : m.gold)}
      {box([0, 1.55, -2.8], [5.8, 3, .15], m.wall)}
      {box([0, 2.97, -2.7], [5.8, .09, .18], m.gold)}
      {box([0, 2.32, -2.69], [4.6, .75, .04], m.foundation)}
      {sign(room.label, [0, 2.34, -2.65], [4.5, .65, 1])}
      {box([room.position[0] < 0 ? -2.82 : 2.82, 1.1, 0], [.08, 2.1, 5.6], m.glass)}
      {box([room.position[0] < 0 ? -2.82 : 2.82, 2.16, 0], [.12, .08, 5.7], m.gold)}
      {room.kind === "agents" ? <>
        {[-1.55, 0, 1.55].map((x, i) => <group key={x}>
          {box([x, .8, -.75], [1.2, .12, .65], m.gold)}
          {box([x, .42, -.75], [.09, .8, .58], m.wall)}
          {box([x, 1.35, -1.35], [1.04, 1.1, .08], m.gold)}
          <mesh position={[x, 1.35, -1.29]} scale={[.92, .98, 1]} geometry={g.plane} material={resources.photoMaterials[i]} />
          {box([x, .45, .05], [.55, .1, .55], m.ivory)}
        </group>)}
        {[3, 4, 5].map((i) => <group key={i} position={[-1.55 + (i - 3) * 1.55, 0, 1.6]}>
          {box([0, 1.25, -.3], [1.05, 1.1, .08], m.gold)}
          <mesh position={[0, 1.25, -.24]} scale={[.92, .98, 1]} geometry={g.plane} material={resources.photoMaterials[i]} />
        </group>)}
      </> : room.kind === "analytics" ? <>
        {[-1.7, 0, 1.7].map((x) => <group key={x}>
          {box([x, 1.44, -1.8], [1.45, 1.05, .12], m.screen)}
          {box([x, .76, -.8], [1.35, .1, .7], m.gold)}
          {box([x, .4, -.8], [.08, .75, .6], m.wall)}
        </group>)}
        {desk(0, 1.2, Math.PI)}
      </> : room.kind === "settings" ? <>
        {[-1.7, 0, 1.7].map((x) => <group key={x}>
          {box([x, 1.1, -1.7], [1.25, 2, .65], m.foundation)}
          {box([x, 1.3, -1.34], [1, 1.1, .06], m.screen)}
          {box([x, .55, -1.29], [.8, .04, .03], m.light)}
        </group>)}
        {desk(0, 1.15, Math.PI)}
      </> : room.kind === "departments" ? <>
        {desk(-1.3, -1, 0)}{desk(1.3, -1, 0)}
        {box([0, .8, 1.35], [2.5, .12, .8], m.gold)}
        {box([0, .4, 1.35], [.15, .8, .65], m.wall)}
      </> : room.kind === "workspace" ? <>
        {desk(-1.15, -.5, .25)}
        {box([1.15, .8, .1], [1.5, .12, 1.1], m.gold)}
        {cylinder([1.15, .4, .1], [.12, .8, .12], m.wall)}
        {box([1.2, 1.5, -1.7], [1.9, 1.1, .08], m.screen)}
        {box([1.2, .45, 1.6], [1.7, .4, .55], m.ivory)}
      </> : <>
        {desk(0, -.6, 0)}
        {box([-1.7, .45, 1.45], [1, .5, .7], m.ivory)}
        {box([1.7, .45, 1.45], [1, .5, .7], m.ivory)}
        {box([0, .55, 1.6], [1.1, .08, .55], m.gold)}
      </>}
    </group>)}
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

export default function Building({ selected, onSelect, onUnavailable }) {
  return <Canvas className="demo-canvas" frameloop="demand" dpr={[1, 1]}
    camera={{ position: [24, 25, 30], fov: 36, near: .1, far: 100 }}
    gl={{ antialias: false, powerPreference: "low-power" }}
    onCreated={({ gl }) => { gl.setClearColor("#080d1b"); }}>
    <ambientLight intensity={1.35} />
    <directionalLight position={[8, 18, 12]} intensity={2.2} color="#fff0d4" />
    <directionalLight position={[-12, 8, -10]} intensity={1.1} color="#a28add" />
    <Suspense fallback={null}><Model selected={selected} onSelect={onSelect} /></Suspense>
    <Controls />
    <ContextWatcher onUnavailable={onUnavailable} />
  </Canvas>;
}
