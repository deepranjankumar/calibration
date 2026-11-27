import React, { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { SkeletonUtils } from 'three-stdlib';
import type { BodyProportions, Landmark3D } from '../../types/examination';

interface ArticulatedBodyMeshProps {
  landmarks: Landmark3D[];
  bodyProportions?: BodyProportions | null;
  highlightColor?: string;
  isHighlighted?: boolean;
}

/**
 * Aligns bone B's world direction (toward child C) to targetWorldDir by rotating B in its parent's local frame.
 */
function alignBoneToward(
  bone: THREE.Object3D | undefined,
  child: THREE.Object3D | undefined,
  targetWorldDir: THREE.Vector3
) {
  if (!bone || !child || targetWorldDir.lengthSq() < 1e-6) return;
  bone.updateWorldMatrix(true, true);
  const posB = new THREE.Vector3();
  const posC = new THREE.Vector3();
  bone.getWorldPosition(posB);
  child.getWorldPosition(posC);
  const curDir = posC.sub(posB);
  if (curDir.lengthSq() < 1e-6) return;
  curDir.normalize();
  const tgt = targetWorldDir.clone().normalize();

  const worldDelta = new THREE.Quaternion().setFromUnitVectors(curDir, tgt);
  if (bone.parent) {
    const parentWorldQ = new THREE.Quaternion();
    bone.parent.getWorldQuaternion(parentWorldQ);
    const localDelta = parentWorldQ.clone().invert().multiply(worldDelta).multiply(parentWorldQ);
    bone.quaternion.premultiply(localDelta);
  } else {
    bone.quaternion.premultiply(worldDelta);
  }
  bone.updateMatrixWorld(true);
}

/**
 * Real-time rigged 3D anatomical human mesh driven frame-by-frame by 33 MediaPipe 3D landmarks.
 * Renders in the cyber-medical glowing cyan wireframe + translucent dark silhouette aesthetic.
 */
export const ArticulatedBodyMesh: React.FC<ArticulatedBodyMeshProps> = ({
  landmarks,
  bodyProportions,
  highlightColor = '#00e5ff',
  isHighlighted = false,
}) => {
  const { scene } = useGLTF('/models/male_base_mesh.glb');

  // Clone scene with bound skeleton so each viewer instance mutates its own bone transforms safely
  const clonedScene = useMemo(() => {
    const clone = SkeletonUtils.clone(scene);
    clone.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        sm.frustumCulled = false;
        sm.material = new THREE.MeshStandardMaterial({
          color: '#032033',
          emissive: isHighlighted ? highlightColor : '#00b4d8',
          emissiveIntensity: 0.45,
          wireframe: true,
          transparent: true,
          opacity: 0.88,
        });
      }
    });
    return clone;
  }, [scene]);

  // Cache bone references + initial rest quaternions/positions
  const rigData = useMemo(() => {
    const bones = new Map<string, THREE.Bone>();
    const restQuats = new Map<string, THREE.Quaternion>();
    let rootBone: THREE.Bone | null = null;
    let rootRestPos = new THREE.Vector3();
    let skeleton: THREE.Skeleton | null = null;

    clonedScene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skeleton = (obj as THREE.SkinnedMesh).skeleton;
      }
      if ((obj as THREE.Bone).isBone) {
        const b = obj as THREE.Bone;
        bones.set(b.name, b);
        restQuats.set(b.name, b.quaternion.clone());
        if (b.name === 'spine') {
          rootBone = b;
          rootRestPos = b.position.clone();
        }
      }
    });

    // Measure rest mesh height to normalize scale to patient proportions
    clonedScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clonedScene);
    const meshHeight = Math.max(1.0, box.max.y - box.min.y);
    return { bones, restQuats, rootBone, rootRestPos, skeleton, meshHeight };
  }, [clonedScene]);

  const groupRef = useRef<THREE.Group>(null);

  // Retarget all major human body bones to the active frame's 33 3D landmarks
  useEffect(() => {
    if (!landmarks || landmarks.length === 0) return;

    const lmMap = new Map<number, THREE.Vector3>();
    landmarks.forEach((lm) => {
      lmMap.set(lm.id, new THREE.Vector3(lm.x, lm.y, lm.z));
    });

    const p0 = lmMap.get(0);
    const p11 = lmMap.get(11);
    const p12 = lmMap.get(12);
    const p13 = lmMap.get(13);
    const p14 = lmMap.get(14);
    const p15 = lmMap.get(15);
    const p16 = lmMap.get(16);
    const p23 = lmMap.get(23);
    const p24 = lmMap.get(24);
    const p25 = lmMap.get(25);
    const p26 = lmMap.get(26);
    const p27 = lmMap.get(27);
    const p28 = lmMap.get(28);
    const p31 = lmMap.get(31);
    const p32 = lmMap.get(32);

    const { bones, restQuats, rootBone, rootRestPos } = rigData;

    // 1. Reset all bones to rest bind pose before applying top-down alignment
    bones.forEach((b, name) => {
      const rq = restQuats.get(name);
      if (rq) b.quaternion.copy(rq);
    });
    if (rootBone) {
      (rootBone as THREE.Bone).position.copy(rootRestPos);
    }
    clonedScene.updateMatrixWorld(true);

    // Update material emissive color dynamically
    clonedScene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const mat = (obj as THREE.SkinnedMesh).material as THREE.MeshStandardMaterial;
        if (mat) {
          mat.emissive.set(isHighlighted ? highlightColor : '#00b4d8');
          mat.emissiveIntensity = isHighlighted ? 0.65 : 0.45;
        }
      }
    });

    // 2. Align root torso & pelvis orientation
    if (p11 && p12 && p23 && p24) {
      const midSh = p11.clone().add(p12).multiplyScalar(0.5);
      const midHip = p23.clone().add(p24).multiplyScalar(0.5);
      const spineDir = midSh.clone().sub(midHip);

      // Position pelvis translation in scene coordinates
      if (groupRef.current) {
        groupRef.current.position.set(midHip.x, midHip.y - 0.02, midHip.z);
      }

      const spine = bones.get('spine');
      const spine3 = bones.get('spine.003') || bones.get('spine.002');
      alignBoneToward(spine, spine3, spineDir);

      // Align coronal shoulder roll (yaw/twist) so chest faces patient's forward direction
      const shL = bones.get('shoulder.L') || bones.get('upper_arm.L');
      const shR = bones.get('shoulder.R') || bones.get('upper_arm.R');
      if (spine && shL && shR) {
        spine.updateWorldMatrix(true, true);
        const posL = new THREE.Vector3();
        const posR = new THREE.Vector3();
        shL.getWorldPosition(posL);
        shR.getWorldPosition(posR);
        const curRightToLeft = posL.sub(posR);
        const targetRightToLeft = p11.clone().sub(p12);

        // Project both onto plane perpendicular to spineDir to extract pure twist around spine axis
        const axis = spineDir.clone().normalize();
        const curProj = curRightToLeft.sub(axis.clone().multiplyScalar(curRightToLeft.dot(axis)));
        const tgtProj = targetRightToLeft.sub(axis.clone().multiplyScalar(targetRightToLeft.dot(axis)));
        if (curProj.lengthSq() > 1e-5 && tgtProj.lengthSq() > 1e-5) {
          const twistWorld = new THREE.Quaternion().setFromUnitVectors(curProj.normalize(), tgtProj.normalize());
          if (spine.parent) {
            const pWQ = new THREE.Quaternion();
            spine.parent.getWorldQuaternion(pWQ);
            const localTwist = pWQ.clone().invert().multiply(twistWorld).multiply(pWQ);
            spine.quaternion.premultiply(localTwist);
          } else {
            spine.quaternion.premultiply(twistWorld);
          }
          spine.updateMatrixWorld(true);
        }
      }

      // 3. Head / Cervical alignment
      if (p0) {
        alignBoneToward(bones.get('spine.004'), bones.get('spine.005'), p0.clone().sub(midSh));
      }
    }

    // 4. Upper Limbs (Left & Right Arms)
    if (p11 && p13) {
      alignBoneToward(bones.get('upper_arm.L'), bones.get('forearm.L'), p13.clone().sub(p11));
    }
    if (p13 && p15) {
      alignBoneToward(bones.get('forearm.L'), bones.get('hand.L'), p15.clone().sub(p13));
    }
    if (p12 && p14) {
      alignBoneToward(bones.get('upper_arm.R'), bones.get('forearm.R'), p14.clone().sub(p12));
    }
    if (p14 && p16) {
      alignBoneToward(bones.get('forearm.R'), bones.get('hand.R'), p16.clone().sub(p14));
    }

    // 5. Lower Limbs (Left & Right Thighs, Shins, Feet)
    if (p23 && p25) {
      alignBoneToward(bones.get('thigh.L'), bones.get('shin.L'), p25.clone().sub(p23));
    }
    if (p25 && p27) {
      alignBoneToward(bones.get('shin.L'), bones.get('foot.L'), p27.clone().sub(p25));
    }
    if (p27 && p31) {
      alignBoneToward(bones.get('foot.L'), bones.get('toe.L'), p31.clone().sub(p27));
    }
    if (p24 && p26) {
      alignBoneToward(bones.get('thigh.R'), bones.get('shin.R'), p26.clone().sub(p24));
    }
    if (p26 && p28) {
      alignBoneToward(bones.get('shin.R'), bones.get('foot.R'), p28.clone().sub(p26));
    }
    if (p28 && p32) {
      alignBoneToward(bones.get('foot.R'), bones.get('toe.R'), p32.clone().sub(p28));
    }
  }, [landmarks, rigData, clonedScene, highlightColor, isHighlighted]);

  const heightScale = useMemo(() => {
    const targetH = bodyProportions ? bodyProportions.estimated_height_cm / 100.0 : 1.75;
    return targetH / rigData.meshHeight;
  }, [bodyProportions, rigData.meshHeight]);

  return (
    <group ref={groupRef} scale={[heightScale, heightScale, heightScale]}>
      <primitive object={clonedScene} />
    </group>
  );
};

useGLTF.preload('/models/male_base_mesh.glb');
