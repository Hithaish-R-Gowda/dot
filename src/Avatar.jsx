import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { DataTexture, LinearFilter, MathUtils } from 'three';

const INK = '#b8e9c9';
const EYE_DOTS = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]];
const EXPRESSIONS = {
  listening: { smile: 0.17, eye: 1, open: 0, tilt: 0 },
  checking: { smile: 0, eye: 0.7, open: 0, tilt: 0 },
  responding: { smile: 0.12, eye: 0.9, open: 0.35, tilt: 0.04 },
  question: { smile: 0, eye: 1.1, open: 1, tilt: -0.13 },
  matched: { smile: 0.26, eye: 0.75, open: 0, tilt: 0.08 },
  resolved: { smile: 0.31, eye: 0.5, open: 0, tilt: 0 },
  concerned: { smile: -0.18, eye: 1.2, open: 0, tilt: -0.08 },
};

function facePoints(expression, blink = 1) {
  const points = [];
  const addDot = (x, y) => points.push(x, y, 0.16 - 0.15 * (x * x + y * y));

  for (const side of [-1, 1]) {
    for (const [column, row] of EYE_DOTS) {
      addDot(side * 0.67 + column * 0.155, 0.34 + row * 0.17 * expression.eye * blink);
    }
  }

  for (let index = 0; index < 7; index += 1) {
    const t = index / 3 - 1;
    const angle = index / 7 * Math.PI * 2;
    const x = MathUtils.lerp(t * 0.5, Math.cos(angle) * 0.23, expression.open);
    const y = MathUtils.lerp(
      -0.36 - expression.smile * (1 - t * t),
      -0.41 + Math.sin(angle) * 0.19,
      expression.open,
    );
    addDot(x, y);
  }

  return points;
}

function dotTexture() {
  const size = 32;
  const middle = (size - 1) / 2;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const radius = Math.hypot(x - middle, y - middle) / middle;
      const opacity = MathUtils.clamp((0.84 - radius) * 12, 0, 1);
      data.set([255, 255, 255, Math.round(opacity * 255)], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function AvatarScene({ expression, state, reducedMotion }) {
  const rig = useRef();
  const face = useRef();
  const material = useRef();
  const texture = useMemo(dotTexture, []);
  const initial = useMemo(() => Float32Array.from(facePoints(EXPRESSIONS.listening)), []);

  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(({ clock, pointer }, delta) => {
    const time = clock.elapsedTime;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-12 * delta);
    const blink = reducedMotion ? 1 : MathUtils.clamp(Math.abs(time % 4.9 - 4.6) / 0.13, 0.1, 1);
    const target = facePoints(expression, blink);
    const position = face.current;
    for (let index = 0; index < target.length; index += 1) {
      position.array[index] = MathUtils.lerp(position.array[index], target[index], ease);
    }
    position.needsUpdate = true;
    material.current.opacity = state === 'checking' && !reducedMotion ? 0.77 + Math.sin(time * 5) * 0.19 : 1;
    rig.current.position.y = reducedMotion ? 0 : Math.sin(time * 1.6) * 0.055;
    rig.current.rotation.x = reducedMotion ? 0 : -pointer.y * 0.11;
    rig.current.rotation.y = reducedMotion ? 0 : pointer.x * 0.2 + Math.sin(time * 0.95) * 0.075;
    rig.current.rotation.z = MathUtils.lerp(rig.current.rotation.z, expression.tilt, ease);
  });

  return (
    <points ref={rig}>
      <bufferGeometry>
        <bufferAttribute ref={face} attach="attributes-position" args={[initial, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={material}
        map={texture}
        color={INK}
        size={0.45}
        transparent
        alphaTest={0.015}
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  );
}

function FaceFallback({ expression }) {
  const points = facePoints(expression);
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
      <div style={{ position: 'relative', width: 'min(54%, 145px)', aspectRatio: '1.55', transform: `rotate(${expression.tilt}rad)` }}>
        {points.filter((_, index) => index % 3 === 0).map((x, index) => (
          <span key={index} style={{
            position: 'absolute',
            width: '6%',
            aspectRatio: '1',
            left: `${50 + x * 50}%`,
            top: `${50 - points[index * 3 + 1] * 72}%`,
            transform: 'translate(-50%, -50%)',
            borderRadius: '50%',
            background: INK,
          }} />
        ))}
      </div>
    </div>
  );
}

class GraphicsBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function Avatar({ state = 'listening' }) {
  const expression = EXPRESSIONS[state] ?? EXPRESSIONS.listening;
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event) => setReducedMotion(event.matches);
    preference.addEventListener('change', handleChange);
    return () => preference.removeEventListener('change', handleChange);
  }, []);

  const fallback = <FaceFallback expression={expression} />;
  return (
    <div aria-hidden="true" style={{ position: 'relative', width: '100%', height: '100%' }}>
      <GraphicsBoundary fallback={fallback}>
        <Canvas
          camera={{ position: [0, 0, 4.6], fov: 35 }}
          dpr={[1, 1.65]}
          fallback={fallback}
          gl={{ alpha: true, antialias: true }}
          frameloop={reducedMotion ? 'demand' : 'always'}
        >
          <AvatarScene expression={expression} state={state} reducedMotion={reducedMotion} />
        </Canvas>
      </GraphicsBoundary>
    </div>
  );
}
