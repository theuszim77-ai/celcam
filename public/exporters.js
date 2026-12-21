import * as THREE from '/vendor/three/three.module.js';

// Coordinate system used internally by studio3d.js & frames:
// Right-handed Y-up (Three.js):
//   x = right, y = up (floor at y = 0), z = forward (facing camera = +z)
// Blender uses right-handed Z-up:
//   bx = x, by = -z, bz = y

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function fmt(n, digits = 4) {
  const v = Number.isFinite(n) ? n : 0;
  return v.toFixed(digits);
}

function v3(p) {
  return new THREE.Vector3(p.x, p.y, p.z);
}

function safeQuatFromTo(fromDir, toDir) {
  const a = fromDir.clone().normalize();
  const b = toDir.clone().normalize();
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return new THREE.Quaternion();
  const dot = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  if (dot < -0.9999) {
    const ortho = Math.abs(a.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const axis = new THREE.Vector3().crossVectors(a, ortho).normalize();
    return new THREE.Quaternion().setFromAxisAngle(axis, Math.PI);
  }
  return new THREE.Quaternion().setFromUnitVectors(a, b);
}

// Compute robust bone world rotations (Y-up Three.js coordinates) from a 33-point skeleton
function computeFrameRotations(joints) {
  const hips = v3(joints.hips);
  const spine = v3(joints.spine);
  const chest = v3(joints.chest);
  const neck = v3(joints.neck);
  const head = v3(joints.head);
  const lSh = v3(joints.lShoulder);
  const rSh = v3(joints.rShoulder);
  const lEl = v3(joints.lElbow);
  const rEl = v3(joints.rElbow);
  const lWr = v3(joints.lWrist);
  const rWr = v3(joints.rWrist);
  const lHip = v3(joints.lHip);
  const rHip = v3(joints.rHip);
  const lKnee = v3(joints.lKnee);
  const rKnee = v3(joints.rKnee);
  const lAnk = v3(joints.lAnkle);
  const rAnk = v3(joints.rAnkle);
  const lFoot = v3(joints.lFoot);
  const rFoot = v3(joints.rFoot);

  // Build world orientation basis for hips (X=right, Y=up, Z=forward)
  const hipRight = new THREE.Vector3().subVectors(rHip, lHip).normalize();
  const upDir = new THREE.Vector3().subVectors(chest, hips).normalize();
  const hipFwd = new THREE.Vector3().crossVectors(hipRight, upDir).normalize();
  const orthoUp = new THREE.Vector3().crossVectors(hipFwd, hipRight).normalize();
  const hipsMat = new THREE.Matrix4().makeBasis(hipRight, orthoUp, hipFwd);
  const qHips = new THREE.Quaternion().setFromRotationMatrix(hipsMat);

  const qSpine = safeQuatFromTo(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(chest, spine));
  const qChest = safeQuatFromTo(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(neck, chest));
  const qNeck = safeQuatFromTo(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(head, neck));

  // Head uses face forward if present
  let qHead = qNeck.clone();
  if (joints.headFwd) {
    const hUp = new THREE.Vector3().subVectors(head, neck).normalize();
    const hFwd = v3(joints.headFwd).normalize();
    const hRight = new THREE.Vector3().crossVectors(hUp, hFwd).normalize();
    if (hRight.lengthSq() > 0.01) {
      const hFwdOrtho = new THREE.Vector3().crossVectors(hRight, hUp).normalize();
      const headMat = new THREE.Matrix4().makeBasis(hRight, hUp, hFwdOrtho);
      qHead = new THREE.Quaternion().setFromRotationMatrix(headMat);
    }
  }

  // Arms (rest T-pose: Left goes -X, Right goes +X)
  const qLUpperArm = safeQuatFromTo(new THREE.Vector3(-1, 0, 0), new THREE.Vector3().subVectors(lEl, lSh));
  const qLLowerArm = safeQuatFromTo(new THREE.Vector3(-1, 0, 0), new THREE.Vector3().subVectors(lWr, lEl));
  const qRUpperArm = safeQuatFromTo(new THREE.Vector3(1, 0, 0), new THREE.Vector3().subVectors(rEl, rSh));
  const qRLowerArm = safeQuatFromTo(new THREE.Vector3(1, 0, 0), new THREE.Vector3().subVectors(rWr, rEl));

  // Legs (rest T-pose: Down = -Y)
  const qLUpperLeg = safeQuatFromTo(new THREE.Vector3(0, -1, 0), new THREE.Vector3().subVectors(lKnee, lHip));
  const qLLowerLeg = safeQuatFromTo(new THREE.Vector3(0, -1, 0), new THREE.Vector3().subVectors(lAnk, lKnee));
  const qLFoot = safeQuatFromTo(new THREE.Vector3(0, 0, 1), new THREE.Vector3().subVectors(lFoot, lAnk));

  const qRUpperLeg = safeQuatFromTo(new THREE.Vector3(0, -1, 0), new THREE.Vector3().subVectors(rKnee, rHip));
  const qRLowerLeg = safeQuatFromTo(new THREE.Vector3(0, -1, 0), new THREE.Vector3().subVectors(rAnk, rKnee));
  const qRFoot = safeQuatFromTo(new THREE.Vector3(0, 0, 1), new THREE.Vector3().subVectors(rFoot, rAnk));

  return {
    Hips: qHips,
    Spine: qSpine,
    Chest: qChest,
    Neck: qNeck,
    Head: qHead,
    LeftUpperArm: qLUpperArm,
    LeftLowerArm: qLLowerArm,
    RightUpperArm: qRUpperArm,
    RightLowerArm: qRLowerArm,
    LeftUpperLeg: qLUpperLeg,
    LeftLowerLeg: qLLowerLeg,
    LeftFoot: qLFoot,
    RightUpperLeg: qRUpperLeg,
    RightLowerLeg: qRLowerLeg,
    RightFoot: qRFoot,
  };
}

function localEulerDeg(qParent, qWorld) {
  const qLocal = qParent.clone().invert().multiply(qWorld);
  const euler = new THREE.Euler().setFromQuaternion(qLocal, 'ZXY');
  return [
    THREE.MathUtils.radToDeg(euler.z),
    THREE.MathUtils.radToDeg(euler.x),
    THREE.MathUtils.radToDeg(euler.y),
  ];
}

// --- 1. Export BVH (Native Blender: File > Import > Motion Capture (.bvh)) ---

export function exportBVH(frames, fps = 30) {
  if (!frames || frames.length === 0) throw new Error('Nenhum frame gravado para exportar.');
  const scale = 100; // meters -> centimeters (Blender default BVH friendly)

  const f0 = frames[0].joints;
  const dist = (a, b) => v3(a).distanceTo(v3(b)) * scale;

  const spineLen = Math.max(12, dist(f0.hips, f0.spine));
  const chestLen = Math.max(14, dist(f0.spine, f0.chest));
  const neckLen = Math.max(10, dist(f0.chest, f0.neck));
  const headLen = Math.max(12, dist(f0.neck, f0.head));
  const hipHalf = Math.max(8, dist(f0.lHip, f0.rHip) * 0.5);
  const shHalf = Math.max(15, dist(f0.lShoulder, f0.rShoulder) * 0.5);
  const upperArmL = Math.max(20, dist(f0.lShoulder, f0.lElbow));
  const lowerArmL = Math.max(20, dist(f0.lElbow, f0.lWrist));
  const upperArmR = Math.max(20, dist(f0.rShoulder, f0.rElbow));
  const lowerArmR = Math.max(20, dist(f0.rElbow, f0.rWrist));
  const upperLegL = Math.max(30, dist(f0.lHip, f0.lKnee));
  const lowerLegL = Math.max(30, dist(f0.lKnee, f0.lAnkle));
  const footL = Math.max(10, dist(f0.lAnkle, f0.lFoot));
  const upperLegR = Math.max(30, dist(f0.rHip, f0.rKnee));
  const lowerLegR = Math.max(30, dist(f0.rKnee, f0.rAnkle));
  const footR = Math.max(10, dist(f0.rAnkle, f0.rFoot));

  const hierarchy = `HIERARCHY
ROOT Hips
{
  OFFSET 0.00 0.00 0.00
  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
  JOINT Spine
  {
    OFFSET 0.00 ${fmt(spineLen, 2)} 0.00
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT Chest
    {
      OFFSET 0.00 ${fmt(chestLen, 2)} 0.00
      CHANNELS 3 Zrotation Xrotation Yrotation
      JOINT Neck
      {
        OFFSET 0.00 ${fmt(neckLen, 2)} 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT Head
        {
          OFFSET 0.00 ${fmt(headLen, 2)} 0.00
          CHANNELS 3 Zrotation Xrotation Yrotation
          End Site
          {
            OFFSET 0.00 18.00 0.00
          }
        }
      }
      JOINT LeftUpperArm
      {
        OFFSET ${fmt(-shHalf, 2)} ${fmt(chestLen * 0.55, 2)} 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT LeftLowerArm
        {
          OFFSET ${fmt(-upperArmL, 2)} 0.00 0.00
          CHANNELS 3 Zrotation Xrotation Yrotation
          End Site
          {
            OFFSET ${fmt(-lowerArmL, 2)} 0.00 0.00
          }
        }
      }
      JOINT RightUpperArm
      {
        OFFSET ${fmt(shHalf, 2)} ${fmt(chestLen * 0.55, 2)} 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT RightLowerArm
        {
          OFFSET ${fmt(upperArmR, 2)} 0.00 0.00
          CHANNELS 3 Zrotation Xrotation Yrotation
          End Site
          {
            OFFSET ${fmt(lowerArmR, 2)} 0.00 0.00
          }
        }
      }
    }
  }
  JOINT LeftUpperLeg
  {
    OFFSET ${fmt(-hipHalf, 2)} 0.00 0.00
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT LeftLowerLeg
    {
      OFFSET 0.00 ${fmt(-upperLegL, 2)} 0.00
      CHANNELS 3 Zrotation Xrotation Yrotation
      JOINT LeftFoot
      {
        OFFSET 0.00 ${fmt(-lowerLegL, 2)} 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        End Site
        {
          OFFSET 0.00 0.00 ${fmt(footL, 2)}
        }
      }
    }
  }
  JOINT RightUpperLeg
  {
    OFFSET ${fmt(hipHalf, 2)} 0.00 0.00
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT RightLowerLeg
    {
      OFFSET 0.00 ${fmt(-upperLegR, 2)} 0.00
      CHANNELS 3 Zrotation Xrotation Yrotation
      JOINT RightFoot
      {
        OFFSET 0.00 ${fmt(-lowerLegR, 2)} 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        End Site
        {
          OFFSET 0.00 0.00 ${fmt(footR, 2)}
        }
      }
    }
  }
}
`;

  const lines = [
    hierarchy,
    'MOTION',
    `Frames: ${frames.length}`,
    `Frame Time: ${fmt(1 / fps, 6)}`,
  ];

  const identity = new THREE.Quaternion();
  const prevQuats = {};
  const alignHemi = (name, q) => {
    const out = q.clone();
    if (prevQuats[name] && prevQuats[name].dot(out) < 0) {
      out.set(-out.x, -out.y, -out.z, -out.w);
    }
    prevQuats[name] = out;
    return out;
  };

  for (const frame of frames) {
    const j = frame.joints;
    const rawR = computeFrameRotations(j);
    const r = {};
    for (const k of Object.keys(rawR)) r[k] = alignHemi(k, rawR[k]);
    const hipPos = [j.hips.x * scale, j.hips.y * scale, j.hips.z * scale];

    const vals = [
      ...hipPos,
      ...localEulerDeg(identity, r.Hips),
      ...localEulerDeg(r.Hips, r.Spine),
      ...localEulerDeg(r.Spine, r.Chest),
      ...localEulerDeg(r.Chest, r.Neck),
      ...localEulerDeg(r.Neck, r.Head),
      ...localEulerDeg(r.Chest, r.LeftUpperArm),
      ...localEulerDeg(r.LeftUpperArm, r.LeftLowerArm),
      ...localEulerDeg(r.Chest, r.RightUpperArm),
      ...localEulerDeg(r.RightUpperArm, r.RightLowerArm),
      ...localEulerDeg(r.Hips, r.LeftUpperLeg),
      ...localEulerDeg(r.LeftUpperLeg, r.LeftLowerLeg),
      ...localEulerDeg(r.LeftLowerLeg, r.LeftFoot),
      ...localEulerDeg(r.Hips, r.RightUpperLeg),
      ...localEulerDeg(r.RightUpperLeg, r.RightLowerLeg),
      ...localEulerDeg(r.RightLowerLeg, r.RightFoot),
    ];
    lines.push(vals.map((v) => fmt(v, 3)).join(' '));
  }

  downloadBlob(lines.join('\n') + '\n', `celcam-mocap-${Date.now()}.bvh`, 'text/plain;charset=utf-8');
}

// --- 2. Export Blender Python Script (.py) — creates Armature + optional Mannequin + exact keyframes ---

export function exportBlenderScript(frames, fps = 30) {
  if (!frames || frames.length === 0) throw new Error('Nenhum frame gravado para exportar.');

  // Convert Three.js Y-up (x, y, z) -> Blender Z-up (x, -z, y)
  const toBlender = (p) => [
    Number(p.x.toFixed(4)),
    Number((-p.z).toFixed(4)),
    Number(p.y.toFixed(4)),
  ];

  const compactFrames = frames.map((f) => {
    const j = f.joints;
    const out = {};
    for (const k of [
      'hips', 'spine', 'chest', 'neck', 'head',
      'lShoulder', 'lElbow', 'lWrist',
      'rShoulder', 'rElbow', 'rWrist',
      'lHip', 'lKnee', 'lAnkle', 'lFoot',
      'rHip', 'rKnee', 'rAnkle', 'rFoot',
    ]) {
      if (j[k]) out[k] = toBlender(j[k]);
    }
    // Optional 3D finger landmarks anchored to wrist
    if (f.hands && (f.hands.left || f.hands.right)) {
      out.hands = {};
      for (const side of ['left', 'right']) {
        const pts = f.hands[side];
        const wristKey = side === 'left' ? 'lWrist' : 'rWrist';
        if (pts && pts.length >= 21 && j[wristKey]) {
          const w0 = pts[0];
          const w = j[wristKey];
          out.hands[side] = pts.map((p) =>
            toBlender({
              x: w.x + (p.x - w0.x),
              y: w.y + (p.y - w0.y),
              z: w.z + (p.z - w0.z),
            })
          );
        }
      }
    }
    return out;
  });

  const payload = JSON.stringify({ fps, frames: compactFrames });

  const pyScript = `"""
CelCam Motion Capture Importer for Blender (3.x / 4.x)
Como usar:
  1. Abra o Blender
  2. Vá na aba "Scripting" -> "Open" -> selecione este arquivo .py
  3. Clique em "Run Script" (▶)
  4. Aperte Espaço para ver a animação!

Ele cria automaticamente:
  - Uma Armature ("CelCam_Rig") com todos os ossos animados em ${fps} FPS
  - Um manequim 3D de estúdio ("CelCam_Mannequin") parentado aos ossos
  - Eixos Z-up nativos do Blender, prontos para retargeting!
"""

import json
import bpy
from mathutils import Vector, Matrix

DATA = json.loads(r'''${payload}''')
FPS = int(DATA["fps"])
FRAMES = DATA["frames"]

if not FRAMES:
    raise RuntimeError("Nenhum frame encontrado no arquivo.")

# Bone definitions: (name, head_key, tail_key, parent_name, radius)
BONE_DEFS = [
    ("Hips", "hips", "spine", None, 0.085),
    ("Spine", "spine", "chest", "Hips", 0.08),
    ("Chest", "chest", "neck", "Spine", 0.095),
    ("Neck", "neck", "head", "Chest", 0.045),
    ("UpperArm.L", "lShoulder", "lElbow", "Chest", 0.045),
    ("Forearm.L", "lElbow", "lWrist", "UpperArm.L", 0.036),
    ("UpperArm.R", "rShoulder", "rElbow", "Chest", 0.045),
    ("Forearm.R", "rElbow", "rWrist", "UpperArm.R", 0.036),
    ("Thigh.L", "lHip", "lKnee", "Hips", 0.062),
    ("Shin.L", "lKnee", "lAnkle", "Thigh.L", 0.045),
    ("Foot.L", "lAnkle", "lFoot", "Shin.L", 0.038),
    ("Thigh.R", "rHip", "rKnee", "Hips", 0.062),
    ("Shin.R", "rKnee", "rAnkle", "Thigh.R", 0.045),
    ("Foot.R", "rAnkle", "rFoot", "Shin.R", 0.038),
]

def set_bsdf_input(bsdf, names, value):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return

def create_mannequin_material():
    name = "CelCam_Clay"
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        set_bsdf_input(bsdf, ["Base Color"], (0.80, 0.82, 0.86, 1.0))
        set_bsdf_input(bsdf, ["Roughness"], 0.40)
        set_bsdf_input(bsdf, ["Metallic"], 0.08)
    return mat

def create_joint_material():
    name = "CelCam_Joint"
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        set_bsdf_input(bsdf, ["Base Color"], (0.14, 0.56, 0.94, 1.0))
        set_bsdf_input(bsdf, ["Roughness"], 0.28)
        set_bsdf_input(bsdf, ["Metallic"], 0.38)
    return mat

# Clear previous CelCam objects if re-running
for obj_name in list(bpy.data.objects.keys()):
    if obj_name.startswith("CelCam_Rig") or obj_name.startswith("Seg_") or obj_name.startswith("Joint_") or obj_name == "Head_Mannequin":
        bpy.data.objects.remove(bpy.data.objects[obj_name], do_unlink=True)
if "CelCam_Mannequin" in bpy.data.collections:
    old_col = bpy.data.collections["CelCam_Mannequin"]
    for o in list(old_col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(old_col)

# Create Armature using frame 0 rest positions
arm_data = bpy.data.armatures.new("CelCam_Rig_Data")
arm_obj = bpy.data.objects.new("CelCam_Rig", arm_data)
bpy.context.collection.objects.link(arm_obj)
bpy.context.view_layer.objects.active = arm_obj
arm_obj.select_set(True)
arm_obj.show_in_front = False

bpy.ops.object.mode_set(mode='EDIT')
f0 = FRAMES[0]
rest_dirs = {}
rest_mats = {}
bones_map = {}

for bname, hk, tk, parent_name, _ in BONE_DEFS:
    eb = arm_data.edit_bones.new(bname)
    eb.head = Vector(f0[hk])
    tail = Vector(f0[tk])
    if (tail - eb.head).length < 0.01:
        tail = eb.head + Vector((0.0, 0.0, 0.1))
    eb.tail = tail
    if parent_name and parent_name in bones_map:
        eb.parent = bones_map[parent_name]
    bones_map[bname] = eb
    rest_dirs[bname] = (eb.tail - eb.head).normalized()
    rest_mats[bname] = eb.matrix.to_3x3().copy()

bpy.ops.object.mode_set(mode='OBJECT')

# Create studio mannequin segments parented to bones
man_col = bpy.data.collections.get("CelCam_Mannequin")
if man_col is None:
    man_col = bpy.data.collections.new("CelCam_Mannequin")
    bpy.context.scene.collection.children.link(man_col)

clay_mat = create_mannequin_material()
joint_mat = create_joint_material()

def attach_to_bone(mesh_obj, bone_name):
    for c in list(mesh_obj.users_collection):
        c.objects.unlink(mesh_obj)
    man_col.objects.link(mesh_obj)
    mesh_obj.parent = arm_obj
    mesh_obj.parent_type = 'BONE'
    mesh_obj.parent_bone = bone_name
    # Undo bone length offset (Blender bone parent places child at bone tail)
    blen = arm_data.bones[bone_name].length
    mesh_obj.matrix_parent_inverse = Matrix.Translation((0.0, -blen * 0.5, 0.0))

for bname, hk, tk, _, radius in BONE_DEFS:
    blen = arm_data.bones[bname].length
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=radius, depth=max(0.05, blen * 0.92), location=(0, 0, 0))
    seg = bpy.context.active_object
    seg.name = f"Seg_{bname}"
    seg.rotation_euler = (1.5707963, 0.0, 0.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bpy.ops.object.shade_smooth()
    seg.data.materials.append(clay_mat)
    attach_to_bone(seg, bname)

    # Joint sphere at head
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=radius * 0.92, location=(0, -blen * 0.5, 0))
    js = bpy.context.active_object
    js.name = f"Joint_{bname}"
    bpy.ops.object.shade_smooth()
    js.data.materials.append(joint_mat)
    attach_to_bone(js, bname)

# Sculpted Head sphere
bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=0.105, location=(0, arm_data.bones["Neck"].length * 0.85, 0))
head_obj = bpy.context.active_object
head_obj.name = "Head_Mannequin"
head_obj.scale = (0.86, 1.05, 0.96)
bpy.ops.object.shade_smooth()
head_obj.data.materials.append(clay_mat)
attach_to_bone(head_obj, "Neck")

# Animate pose bones using exact world-space direction alignment (quaternion)
scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = len(FRAMES)

bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode='POSE')

if not arm_obj.animation_data:
    arm_obj.animation_data_create()
action = bpy.data.actions.new(name="CelCam_Action")
arm_obj.animation_data.action = action

for bname, _, _, _, _ in BONE_DEFS:
    pb = arm_obj.pose.bones[bname]
    pb.rotation_mode = 'QUATERNION'

prev_q = {}
for idx, fr in enumerate(FRAMES):
    frame_no = idx + 1
    scene.frame_set(frame_no)

    # Move root hips
    hips_pb = arm_obj.pose.bones["Hips"]
    delta_world = Vector(fr["hips"]) - Vector(f0["hips"])
    hips_pb.location = rest_mats["Hips"].inverted() @ delta_world
    hips_pb.keyframe_insert(data_path="location", frame=frame_no)

    # Align every bone along its tracked segment vector (with quaternion hemisphere continuity)
    for bname, hk, tk, _, _ in BONE_DEFS:
        pb = arm_obj.pose.bones[bname]
        cur_vec = Vector(fr[tk]) - Vector(fr[hk])
        if cur_vec.length < 1e-5:
            continue
        cur_dir = cur_vec.normalized()
        q_world = rest_dirs[bname].rotation_difference(cur_dir)
        new_world_mat = q_world.to_matrix() @ rest_mats[bname]

        pb.matrix = Matrix.Translation(pb.head) @ new_world_mat.to_4x4()
        bpy.context.view_layer.update()

        q_local = pb.rotation_quaternion.copy()
        if bname in prev_q and prev_q[bname].dot(q_local) < 0.0:
            q_local.negate()
            pb.rotation_quaternion = q_local
        prev_q[bname] = q_local.copy()
        pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_no)

bpy.ops.object.mode_set(mode='OBJECT')
scene.frame_set(1)
print(f"[CelCam] Animação importada com sucesso! {len(FRAMES)} frames @ {FPS} FPS.")
`;

  downloadBlob(pyScript, `celcam-blender-${Date.now()}.py`, 'text/x-python;charset=utf-8');
}

// --- 3. Export raw JSON ---

export function exportJSON(frames, fps = 30) {
  if (!frames || frames.length === 0) throw new Error('Nenhum frame gravado para exportar.');
  const payload = {
    generator: 'CelCam 3D Studio',
    coordinateSystem: 'threejs-y-up-meters',
    blenderConversion: 'blender = (x, -z, y)',
    fps,
    frameCount: frames.length,
    frames,
  };
  downloadBlob(JSON.stringify(payload, null, 2), `celcam-mocap-${Date.now()}.json`, 'application/json;charset=utf-8');
}
