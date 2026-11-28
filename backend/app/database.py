from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

# Handle sqlite vs postgresql connection parameters
connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False, "timeout": 30}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def init_db():
    from app.models import examination
    from sqlalchemy import text
    Base.metadata.create_all(bind=engine)
    try:
        with engine.connect() as conn:
            if settings.DATABASE_URL.startswith("sqlite"):
                conn.execute(text("PRAGMA journal_mode=WAL;"))
                conn.execute(text("PRAGMA busy_timeout=30000;"))
            # Migration check for examination_steps
            res_steps = conn.execute(text("PRAGMA table_info(examination_steps);")).fetchall()
            cols_steps = [r[1] for r in res_steps]
            if "patient_question_hi" not in cols_steps:
                conn.execute(text("ALTER TABLE examination_steps ADD COLUMN patient_question_hi TEXT;"))

            # Migration check for examinations
            res_exams = conn.execute(text("PRAGMA table_info(examinations);")).fetchall()
            cols_exams = [r[1] for r in res_exams]
            new_exam_cols = {
                "selected_point": "JSON",
                "point_analysis": "JSON",
                "custom_prescription": "JSON",
                "workflow_state": "JSON",
                "operator_validation": "JSON",
                "assessment_decision": "JSON",
                "practitioner_verification": "JSON",
                "follow_up_plan": "JSON",
            }
            for col_name, col_type in new_exam_cols.items():
                if col_name not in cols_exams:
                    conn.execute(text(f"ALTER TABLE examinations ADD COLUMN {col_name} {col_type};"))

            # Migration check for biomechanical_measurements
            res_meas = conn.execute(text("PRAGMA table_info(biomechanical_measurements);")).fetchall()
            cols_meas = [r[1] for r in res_meas]
            if "kinematic_profile" not in cols_meas:
                conn.execute(text("ALTER TABLE biomechanical_measurements ADD COLUMN kinematic_profile JSON;"))
            conn.commit()
    except Exception as e:
        print(f"[init_db] Migration notice: {e}")
