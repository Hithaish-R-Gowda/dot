import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { MathUtils, QuadraticBezierCurve3, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FACES = {
  listening: { eye: 1, smile: 0.14, width: 0.29, tilt: 0, brow: 0 },
  checking: { eye: 0.72, smile: 0, width: 0.23, tilt: 0.08, brow: -0.12 },
  troubleshooting: { eye: 0.64, smile: -0.11, width: 0.28, tilt: -0.1, brow: -0.28 },
  attachment: { eye: 1.15, smile: 0.1, width: 0.21, tilt: 0.11, brow: 0.23 },
  redirect: { eye: 1.04, smile: 0, width: 0.19, tilt: -0.16, brow: 0.28 },
  healthy: { eye: 0.88, smile: 0.29, width: 0.37, tilt: 0.05, brow: 0.12 },
  failed: { eye: 0.76, smile: -0.25, width: 0.22, tilt: -0.12, brow: -0.24 },
  responding: { eye: 1, smile: 0.22, width: 0.34, tilt: -0.035, brow: 0.08 },
  question: { eye: 1.2, smile: 0.05, width: 0.15, tilt: -0.17, brow: 0.32 },
  concerned: { eye: 0.9, smile: -0.19, width: 0.27, tilt: 0.08, brow: -0.31 },
  matched: { eye: 1, smile: 0.18, width: 0.32, tilt: 0.11, brow: 0.12 },
  resolved: { eye: 0.73, smile: 0.34, width: 0.42, tilt: -0.07, brow: 0.16 },
};

function Mouth({ expression, color }) {
  const { smile, width } = expression;
  const curve = useMemo(() => new QuadraticBezierCurve3(
    new Vector3(-width, 0, 0),
    new Vector3(0, -smile, 0),
    new Vector3(width, 0, 0),
  ), [smile, width]);
  const capRadius = 0.037;

  return (
    <group position={[0, -0.29, 0.85]}>
      <mesh>
        <tubeGeometry args={[curve, 20, capRadius, 8, false]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {[-width, width].map((x) => (
        <mesh key={x} position={[x, 0, 0]}>
          <sphereGeometry args={[capRadius, 12, 8]} />
          <meshBasicMaterial color={color} />
        </mesh>
      ))}
    </group>
  );
}

function Robot({ expression, mood, reducedMotion, cursor }) {
  const head = useRef();
  const eyes = useRef();
  const shell = useMemo(() => new RoundedBoxGeometry(2.7, 1.98, 1.39, 5, 0.48), []);
  const visor = useMemo(() => new RoundedBoxGeometry(2.27, 1.46, 0.28, 5, 0.135), []);
  const color = ['concerned', 'failed'].includes(mood) ? '#ffd88d' : '#b5ffdb';

  useEffect(() => () => {
    shell.dispose();
    visor.dispose();
  }, [shell, visor]);

  useFrame(({ clock }, delta) => {
    if (reducedMotion) return;
    const { x, y } = cursor.current;
    const time = clock.elapsedTime;
    const blink = MathUtils.clamp(Math.abs(time % 4.7 - 4.43) / 0.12, 0.07, 1);
    const turn = head.current.rotation;
    turn.x = MathUtils.damp(turn.x, y * 0.28, 11, delta);
    turn.y = MathUtils.damp(turn.y, x * 0.58, 11, delta);
    turn.z = MathUtils.damp(turn.z, expression.tilt, 9, delta);
    eyes.current.position.x = MathUtils.damp(eyes.current.position.x, x * 0.11, 15, delta);
    eyes.current.position.y = MathUtils.damp(eyes.current.position.y, -y * 0.07, 15, delta);
    for (const eye of eyes.current.children) {
      eye.scale.y = MathUtils.damp(eye.scale.y, expression.eye * blink, 22, delta);
    }
  });

  return (
    <group ref={head} rotation={[0, 0, expression.tilt]}>
      <mesh geometry={shell}>
        <meshStandardMaterial color="#a3cbbb" metalness={0.26} roughness={0.32} />
      </mesh>
      <mesh position={[0, 0.015, 0.66]} geometry={visor}>
        <meshPhysicalMaterial color="#102824" metalness={0.19} roughness={0.31} clearcoat={0.65} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 1.34, 0, -0.08]} rotation={[0, 0, Math.PI / 2]}>
          <mesh>
            <cylinderGeometry args={[0.36, 0.36, 0.24, 32, 1]} />
            <meshStandardMaterial color="#36594d" metalness={0.32} roughness={0.46} />
          </mesh>
          <mesh position={[0, -side * 0.14, 0]}>
            <cylinderGeometry args={[0.23, 0.25, 0.06, 32, 1]} />
            <meshStandardMaterial color="#8fd8b2" metalness={0.3} roughness={0.34} />
          </mesh>
        </group>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.51, 0.39 + (mood === 'question' && side === 1 ? 0.09 : 0), 0.82]}
          rotation={[0, 0, Math.PI / 2 - side * expression.brow]}>
          <capsuleGeometry args={[0.027, 0.17, 5, 10]} />
          <meshBasicMaterial color={color} />
        </mesh>
      ))}
      <group ref={eyes} position={[0, 0, 0]}>
        {[-0.49, 0.49].map((x) => (
          <mesh key={x} position={[x, 0.09, 0.85]} scale={[1, expression.eye, 1]}>
            <capsuleGeometry args={[0.115, 0.16, 8, 16]} />
            <meshBasicMaterial color={color} />
          </mesh>
        ))}
      </group>
      <Mouth expression={expression} color={color} />
    </group>
  );
}

class AvatarBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function Avatar({ state = 'listening' }) {
  const stage = useRef();
  const cursor = useRef({ x: 0, y: 0 });
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = (event) => setReducedMotion(event.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    function track(event) {
      if (event.pointerType === 'touch') return;
      const bounds = stage.current.getBoundingClientRect();
      cursor.current = {
        x: MathUtils.clamp((event.clientX - bounds.left - bounds.width / 2) / 260, -1, 1),
        y: MathUtils.clamp((event.clientY - bounds.top - bounds.height / 2) / 230, -1, 1),
      };
    }
    function reset() { cursor.current = { x: 0, y: 0 }; }
    function leave(event) { if (!event.relatedTarget) reset(); }

    window.addEventListener('pointermove', track, { passive: true });
    window.addEventListener('pointerout', leave);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointermove', track);
      window.removeEventListener('pointerout', leave);
      window.removeEventListener('blur', reset);
      reset();
    };
  }, [reducedMotion]);

  return (
    <div ref={stage} className="avatar-model" aria-hidden="true">
      <AvatarBoundary>
        <Canvas camera={{ position: [0, 0.1, 5.8], fov: 33 }} dpr={[1, 1.75]}
          frameloop={reducedMotion ? 'demand' : 'always'} gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}>
          <hemisphereLight args={['#ecfff7', '#4c665e', 1.8]} />
          <directionalLight position={[-3, 4, 5]} intensity={3.2} color="#e9fff1" />
          <directionalLight position={[3, 2, -3]} intensity={2.8} color="#80eac8" />
          <Robot expression={FACES[state] ?? FACES.listening} mood={state} reducedMotion={reducedMotion} cursor={cursor} />
        </Canvas>
      </AvatarBoundary>
    </div>
  );
}
