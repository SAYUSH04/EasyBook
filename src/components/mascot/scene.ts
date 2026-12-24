import {
  AmbientLight, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, Color, DirectionalLight, ExtrudeGeometry, Group, Material,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, NeutralToneMapping, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  Scene, Shape, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type Pose = 'wave' | 'sleep';

interface Options {
  pose?: Pose;
  /** Floating shapes around the book. */
  shapes?: boolean;
  /** Called once the first frame is on screen, so the still picture can be hidden. */
  onReady?: () => void;
}

const paint = (color: string, o: Partial<MeshPhysicalMaterial> = {}) =>
  new MeshPhysicalMaterial({ color, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.15, envMapIntensity: 0.7, ...o });

const mesh = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => {
  const o = new Mesh(g, m);
  o.position.set(x, y, z);
  return o;
};
const box = (w: number, h: number, d: number, r: number, m: Material, x: number, y: number, z: number) =>
  mesh(new RoundedBoxGeometry(w, h, d, 5, r), m, x, y, z);
const ball = (r: number, m: Material, x = 0, y = 0, z = 0) => mesh(new SphereGeometry(r, 32, 24), m, x, y, z);

const tube = (points: [number, number, number][], r: number, m: Material) => {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const g = new Group();
  g.add(mesh(new TubeGeometry(curve, 28, r, 14), m));
  for (const t of [0, 1]) {
    const p = curve.getPoint(t);
    g.add(ball(r, m, p.x, p.y, p.z));
  }
  return g;
};

function buildBook() {
  const cover = paint('#3f63ff');
  const spine = paint('#2746e0');
  const pages = paint('#ffffff', { roughness: 0.8, clearcoat: 0 });
  const line = paint('#c3cdf0', { roughness: 0.8, clearcoat: 0 });
  const ink = paint('#17132f', { roughness: 0.15 });
  const pink = paint('#ff8fae', { roughness: 0.5, clearcoat: 0.3 });
  const coral = paint('#ff5a7d');
  const white = paint('#ffffff', { roughness: 0.25 });

  const glove = (x: number, y: number, z: number, rot: number) => {
    const g = new Group();
    g.position.set(x, y, z);
    g.rotation.z = rot;
    const palm = ball(0.22, white);
    palm.scale.set(1, 1.05, 0.85);
    g.add(palm);
    for (const [a, l] of [[-0.55, 0.28], [0, 0.33], [0.5, 0.29]]) {
      g.add(tube([[0, 0.05, 0], [Math.sin(a) * l, 0.06 + Math.cos(a) * l, 0]], 0.085, white));
    }
    g.add(tube([[0, 0, 0], [-0.26, 0.02, 0.06]], 0.08, white));
    return g;
  };

  const book = new Group();
  const front = 0.52;
  book.add(
    box(2.15, 2.3, 0.2, 0.095, cover, 0, 0, 0.4),
    box(2.15, 2.3, 0.2, 0.095, cover, 0, 0, -0.4),
    box(0.3, 2.3, 1.0, 0.13, spine, -1.02, 0, 0),
    box(1.98, 2.1, 0.62, 0.03, pages, -0.03, 0, 0),
    box(0.05, 2.12, 0.03, 0.012, spine, -0.8, 0, 0.495),
  );
  for (const z of [-0.2, -0.1, 0, 0.1, 0.2]) {
    book.add(box(0.02, 2, 0.02, 0.005, line, 0.955, 0, z), box(1.8, 0.02, 0.02, 0.005, line, -0.02, 1.045, z));
  }

  const ribbon = new Shape();
  ribbon.moveTo(-0.14, 0.32);
  ribbon.lineTo(0.14, 0.32);
  ribbon.lineTo(0.14, -0.32);
  ribbon.lineTo(0, -0.17);
  ribbon.lineTo(-0.14, -0.32);
  ribbon.closePath();
  book.add(
    mesh(new ExtrudeGeometry(ribbon, { depth: 0.04, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 3 }), coral, 0.72, 0.86, 0.5),
    box(0.3, 0.06, 0.62, 0.025, coral, 0.72, 1.175, 0.24),
  );

  const label = box(0.86, 0.25, 0.06, 0.028, white, 0.1, -0.76, 0.5);
  book.add(label, box(0.5, 0.05, 0.03, 0.013, spine, 0.1, -0.76, 0.535));

  // Face. The open eyes and closed lids swap when it blinks or sleeps.
  const open = new Group();
  const closed = new Group();
  const pupils: Group[] = [];
  for (const x of [-0.36, 0.56]) {
    const eye = new Group();
    eye.position.set(x, 0.24, front - 0.015);
    const iris = ball(0.17, ink);
    iris.scale.set(0.88, 1.12, 0.45);
    eye.add(iris, ball(0.055, white, 0.05, 0.085, 0.06), ball(0.028, white, -0.05, -0.07, 0.066));
    pupils.push(eye);
    open.add(eye);
    const lid = mesh(new TorusGeometry(0.15, 0.036, 12, 26, Math.PI), ink, x, 0.26, front);
    lid.rotation.z = Math.PI;
    closed.add(lid);
  }
  const smile = new Group();
  const lips = new Shape();
  lips.moveTo(-0.22, 0);
  lips.lineTo(0.22, 0);
  lips.absarc(0, 0, 0.22, 0, -Math.PI, true);
  const tongue = ball(0.11, coral, 0, -0.145, 0.035);
  tongue.scale.set(1.1, 0.62, 0.28);
  smile.add(mesh(new ExtrudeGeometry(lips, { depth: 0.03, bevelSize: 0.028, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 24 }), ink), tongue);
  smile.position.set(0.1, -0.05, front - 0.02);
  const snore = ball(0.085, ink, 0.1, -0.15, front - 0.01);
  snore.scale.z = 0.4;
  book.add(open, closed, smile, snore);
  for (const x of [-0.68, 0.88]) {
    const cheek = ball(0.15, pink, x, -0.04, front - 0.025);
    cheek.scale.set(1.1, 0.72, 0.22);
    book.add(cheek);
  }

  // Arms turn at the shoulder.
  const left = new Group();
  left.position.set(-1.12, -0.12, 0);
  left.add(tube([[0, 0, 0], [-0.36, -0.2, 0.1], [-0.36, -0.55, 0.25]], 0.09, ink), glove(-0.36, -0.7, 0.28, Math.PI + 0.1));
  const right = new Group();
  right.position.set(1.05, -0.12, 0);
  right.add(tube([[0, 0, 0], [0.42, 0.02, 0.1], [0.6, 0.48, 0.2]], 0.09, ink), glove(0.66, 0.7, 0.22, -0.25));
  book.add(left, right);

  const legs = new Group();
  for (const x of [-0.4, 0.42]) {
    const foot = ball(0.24, white, x, -1.52, 0.14);
    foot.scale.set(1, 0.62, 1.4);
    legs.add(tube([[x, -1.05, 0], [x, -1.46, 0.02]], 0.1, ink), foot);
  }
  return { book, legs, left, right, open, closed, smile, snore, pupils };
}

/** Draws the mascot on a canvas and keeps it moving. Returns a function that stops it and frees the GPU. */
export function startMascot(canvas: HTMLCanvasElement, { pose = 'wave', shapes = false, onReady }: Options = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.03);
  scene.environment = env.texture;
  scene.add(new AmbientLight('#ffffff', 0.25));
  const key = new DirectionalLight('#ffffff', 2);
  key.position.set(-3.5, 5, 6);
  const rim = new DirectionalLight('#ffc9b8', 1.8);
  rim.position.set(5, 1.5, -2);
  scene.add(key, rim);

  const camera = new PerspectiveCamera(26, 1, 0.1, 50);
  camera.position.set(0, 0.55, 10.2);
  camera.lookAt(0.02, -0.12, 0);

  const parts = buildBook();
  const body = new Group();
  body.add(parts.book, parts.legs);
  scene.add(body);
  if (pose === 'sleep') parts.right.scale.y = -1;

  // A soft round shadow, much cheaper on phones than a real one.
  const shadow = new Mesh(
    new PlaneGeometry(4.4, 2.2),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tint: { value: new Color('#1b2a80') }, strength: { value: 0.42 } },
      vertexShader: 'varying vec2 v; void main(){ v = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 tint; uniform float strength; varying vec2 v; void main(){ float d = 1.0 - smoothstep(0.0, 0.5, length(v)); gl_FragColor = vec4(tint, d * d * strength); }',
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.12, -1.67, 0);
  scene.add(shadow);

  const floating: { o: Mesh; y: number; speed: number; depth: number }[] = [];
  if (shapes) {
    const foil = paint('#e8ecff', { metalness: 0.9, roughness: 0.12, iridescence: 1, iridescenceIOR: 1.9, envMapIntensity: 1.3 });
    const add = (o: Mesh, speed: number, depth: number) => {
      scene.add(o);
      floating.push({ o, y: o.position.y, speed, depth });
    };
    const ring = mesh(new TorusGeometry(0.4, 0.15, 22, 48), foil, -1.75, 1.35, -0.9);
    ring.rotation.set(0.7, 0.6, 0);
    add(ring, 0.9, 0.35);
    add(ball(0.27, paint('#ff7a45'), 1.85, -0.85, 0.5), 1.2, -0.25);
    add(ball(0.16, paint('#ffc93c'), -1.75, -1.3, 0.6), 1.5, -0.4);
    const pill = mesh(new CapsuleGeometry(0.12, 0.38, 8, 18), paint('#ffc93c'), 1.2, 1.62, -0.6);
    pill.rotation.z = -0.7;
    add(pill, 1.1, 0.3);
  }

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);

  const look = { x: 0, y: 0 };
  const eased = { x: 0, y: 0, scroll: 0 };
  let hop = -1;
  let shy = false;
  const onPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    look.x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (window.innerWidth * 0.5)));
    look.y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / (window.innerHeight * 0.5)));
  };
  const onTap = () => {
    if (hop < 0) hop = 0;
  };
  // Looks away while a password is typed.
  const onFocus = () => {
    shy = (document.activeElement as HTMLInputElement | null)?.type === 'password';
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('pointerdown', onPointer, { passive: true });
  canvas.addEventListener('click', onTap);
  document.addEventListener('focusin', onFocus);
  document.addEventListener('focusout', onFocus);

  const draw = (t: number, dt: number) => {
    const ease = 1 - Math.exp(-dt * 6);
    eased.x += (look.x - eased.x) * ease;
    eased.y += (look.y - eased.y) * ease;
    eased.scroll += (Math.min(window.scrollY / 260, 1) - eased.scroll) * ease;

    let lift = 0;
    let spin = 0;
    let squash = Math.sin(t * 2.2) * 0.012;
    if (hop >= 0) {
      hop += dt / 0.85;
      if (hop >= 1) hop = -1;
      else {
        lift = Math.sin(hop * Math.PI) * 0.62;
        spin = (hop * hop * (3 - 2 * hop)) * Math.PI * 2;
        squash = Math.cos(hop * Math.PI * 2) * -0.06;
      }
    }
    const asleep = pose === 'sleep';
    body.position.y = lift;
    body.scale.set(1 - squash, 1 + squash, 1 - squash);
    body.rotation.set(0.04 + eased.y * 0.16, -0.34 + eased.x * 0.55 + eased.scroll * 0.9 + spin, asleep ? 0.05 + Math.sin(t * 1.1) * 0.03 : -0.03 + Math.sin(t * 1.4) * 0.018);
    shadow.scale.setScalar(1 - lift * 0.45);

    parts.right.rotation.z = asleep ? 0 : hop >= 0 ? 0.35 : Math.max(0, Math.sin(t * 0.9)) * Math.sin(t * 9) * 0.28;
    parts.left.rotation.z = hop >= 0 ? -1.1 * Math.sin(hop * Math.PI) : Math.sin(t * 1.4) * 0.05;

    const lidsDown = asleep || shy || t % 3.7 < 0.13;
    parts.open.visible = !lidsDown;
    parts.closed.visible = lidsDown;
    parts.smile.visible = !asleep;
    parts.snore.visible = asleep;
    for (const p of parts.pupils) {
      p.position.x = (p === parts.pupils[0] ? -0.36 : 0.56) + eased.x * 0.05;
      p.position.y = 0.24 - eased.y * 0.05;
    }
    for (const { o, y, speed, depth } of floating) {
      o.position.y = y + Math.sin(t * speed + y * 3) * 0.1 + eased.scroll * depth * 2;
      o.rotation.y += dt * 0.6;
    }
    renderer.render(scene, camera);
  };

  let frame = 0;
  let last = 0;
  let clock = 0.6;
  const loop = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    clock += dt;
    draw(clock, dt);
    frame = requestAnimationFrame(loop);
  };
  const run = (on: boolean) => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (on) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  };
  draw(clock, 0);
  onReady?.();

  // Stops drawing when scrolled away or in a background tab, to save battery.
  let seen = true;
  const update = () => run(seen && !document.hidden);
  const watcher = new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    update();
  });
  watcher.observe(canvas);
  document.addEventListener('visibilitychange', update);

  return () => {
    run(false);
    watcher.disconnect();
    sizes.disconnect();
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('click', onTap);
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('focusout', onFocus);
    document.removeEventListener('visibilitychange', update);
    scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as MeshBasicMaterial).dispose();
      }
    });
    env.dispose();
    pmrem.dispose();
    renderer.dispose();
  };
}
