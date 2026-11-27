import os
import sys
import json
import cv2
import numpy as np

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.vision.pose_tracker import BiomechanicalPoseAnalyzer

def analyze_real_videos():
    videos = [
        r"C:\Body_calibration\backend\uploads\upload_02d70b14.mp4",
        r"C:\Body_calibration\backend\uploads\upload_689c366e.mp4",
        r"C:\Body_calibration\backend\uploads\upload_cec8cddb.mp4"
    ]

    print("=" * 70)
    print("🔬 TESTING REAL PATIENT UPLOADED VIDEOS ON 3D MESH REPLICATION")
    print("=" * 70)

    analyzer = BiomechanicalPoseAnalyzer()

    for idx, video_path in enumerate(videos, 1):
        print(f"\n--- [VIDEO {idx}] {os.path.basename(video_path)} ---")
        if not os.path.exists(video_path):
            print(f"❌ Video not found on disk: {video_path}")
            continue

        cap = cv2.VideoCapture(video_path)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        duration = total_frames / max(1.0, fps)
        file_size_mb = os.path.getsize(video_path) / (1024 * 1024)
        print(f"• File Stats: {w}x{h} px | {total_frames} frames | {fps:.1f} FPS | {duration:.2f}s | {file_size_mb:.2f} MB")

        # Sample a few frames to see body detection rate directly with detector
        detected_frames_raw = 0
        landmark_visibilities = []
        sampled_step = max(1, total_frames // 15)
        sample_frame_idx = 0

        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            if sample_frame_idx % sampled_step == 0:
                if analyzer.detector:
                    try:
                        import mediapipe as mp
                        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
                        det_res = analyzer.detector.detect(mp_img)
                        if det_res.pose_landmarks and len(det_res.pose_landmarks) > 0:
                            detected_frames_raw += 1
                            vis_list = [getattr(lm, 'visibility', 1.0) or 0.8 for lm in det_res.pose_landmarks[0]]
                            landmark_visibilities.append(np.mean(vis_list))
                    except Exception as e:
                        print(f"  Frame detect error: {e}")
            sample_frame_idx += 1
        cap.release()

        print(f"• Raw Body Detection Rate: {detected_frames_raw} / {min(15, total_frames)} sampled frames detected")
        if landmark_visibilities:
            print(f"• Mean Landmark Visibility: {np.mean(landmark_visibilities)*100:.1f}%")

        # Now run full process_video_movement through our pipeline
        output_annotated = video_path.replace(".mp4", "_annotated.mp4")
        result = analyzer.process_video_movement(
            video_path=video_path,
            joint="LUMBAR_SPINE",
            side="RIGHT",
            movement_type="ACTIVE_ROM",
            output_annotated_path=output_annotated,
            is_synthetic_demo=False
        )

        ts = result.get("timeseries_data", [])
        print(f"• Pipeline Result:")
        print(f"    - Frames Tracked: {result.get('frames_tracked')} / {result.get('frames_total')}")
        print(f"    - Range of Motion: {result.get('range_of_motion_deg')}° (Min: {result.get('terminal_extension_deg')}°, Max: {result.get('maximum_flexion_deg')}°)")
        print(f"    - Mean Confidence: {result.get('tracking_confidence_mean')*100:.1f}%")
        print(f"    - Quality Rating: {result.get('quality_rating')}")
        print(f"    - Timeseries 3D Frames for Three.js: {len(ts)} frames")

        if ts:
            f0 = ts[0]
            f_mid = ts[len(ts)//2]
            f_end = ts[-1]
            lms_count0 = len(f0.get("frame_landmarks_3d", []))
            print(f"    - Frame 0: time={f0.get('time_sec')}s, angle={f0.get('flexion_angle_deg')}°, 3D joints={lms_count0}")
            print(f"    - Mid Frame: time={f_mid.get('time_sec')}s, angle={f_mid.get('flexion_angle_deg')}°")
            print(f"    - End Frame: time={f_end.get('time_sec')}s, angle={f_end.get('flexion_angle_deg')}°")

            # Check displacement between start and mid to confirm real movement
            if lms_count0 == 33 and len(f_mid.get("frame_landmarks_3d", [])) == 33:
                # Compare leg/hip/spine position change
                pt_start = np.array([f0["frame_landmarks_3d"][26]["x"], f0["frame_landmarks_3d"][26]["y"], f0["frame_landmarks_3d"][26]["z"]])
                pt_mid = np.array([f_mid["frame_landmarks_3d"][26]["x"], f_mid["frame_landmarks_3d"][26]["y"], f_mid["frame_landmarks_3d"][26]["z"]])
                displacement = np.linalg.norm(pt_mid - pt_start)
                print(f"    - Knee 3D Movement Excursion: {displacement:.3f}m")

if __name__ == "__main__":
    analyze_real_videos()

