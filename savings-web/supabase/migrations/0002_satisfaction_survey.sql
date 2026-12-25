-- แบบประเมินความพึงพอใจต่อระบบ: เพิ่มชุดคำตอบชนิด sat (1 ชุดต่อสมาชิก)
alter table public.survey_responses drop constraint survey_responses_stage_check;
alter table public.survey_responses add constraint survey_responses_stage_check check (stage in ('pre','post','sat'));
