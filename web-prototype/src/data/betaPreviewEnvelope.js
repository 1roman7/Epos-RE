import { buildWeekFromOffset, getTodayIso } from './eposConstants';

/**
 * Browser-only beta preview dataset used exclusively when running outside the
 * Android WebView (`!window.EposNative`) on localhost/127.0.0.1 so UI layout,
 * distance learning badges, teacher display, and edge wrapping can be reviewed
 * safely before shipping an APK/OTA release.
 */
export function buildBetaPreviewEnvelope() {
  const todayIso = getTodayIso();
  const week = buildWeekFromOffset(0);
  const days = week?.days || [];
  const prevDayIso = (days.find((d) => d.iso < todayIso) || days[0])?.iso || todayIso;
  const nowYear = Number(todayIso.slice(0, 4)) || 2026;
  const nowMonth = Number(todayIso.slice(5, 7)) || 12;
  const periodStart = `${nowMonth >= 9 ? nowYear : nowYear - 1}-09-01`;
  const periodEnd = `${nowMonth < 9 ? nowYear : nowYear + 1}-06-30`;

  return {
    authSummary: {
      hasSession: true,
      label: 'Демо Студент',
      profileId: 999,
      profileType: 'student',
      mode: 'Бета-превью',
    },
    liveData: {
      fetchedAt: Date.now(),
      selectedStudentId: 999,
      userProfile: {
        id: 999,
        type: 'student',
        last_name: 'Студент',
        first_name: 'Демо',
        middle_name: '',
      },
      students: [
        {
          id: 999,
          user_name: 'Демо Студент',
          class_unit: { display_name: 'Группа 101' },
          school: { short_name: 'Учебное заведение (демо)' },
          groups: [
            {
              id: 701,
              name: 'Группа 101',
              subject_id: 10,
              subject_name: 'Информатика',
              teacher_id: 501,
            },
            {
              id: 702,
              name: 'Группа 101',
              subject_id: 11,
              subject_name: 'Математика',
              teacher_id: 502,
            },
            {
              id: 703,
              name: 'Группа 101',
              subject_id: 12,
              subject_name: 'Физика',
              teacher_id: 503,
            },
          ],
        },
      ],
      subjects: [
        { id: 10, name: 'Информатика' },
        { id: 11, name: 'Математика' },
        { id: 12, name: 'Физика' },
      ],
      teacherProfiles: [
        {
          id: 501,
          name: 'Преподаватель А',
          subject_ids: [10],
          group_ids: [701],
        },
        {
          id: 502,
          name: 'Преподаватель Б',
          subject_ids: [11],
          group_ids: [702],
        },
        {
          id: 503,
          name: 'Преподаватель В',
          subject_ids: [12],
          group_ids: [703],
        },
      ],
      rooms: [
        { id: 1, number: '204', name: 'Кабинет информатики' },
        { id: 2, number: '101', name: 'Учебная аудитория' },
      ],
      controlForms: [
        { id: 1, name: 'Практическая работа' },
        { id: 2, name: 'Контрольная работа' },
      ],
      periods: [
        {
          id: 1,
          name: '1 семестр',
          start_iso: periodStart,
          end_iso: periodEnd,
        },
      ],
      vkChatCalls: [
        {
          id: 4001,
          lesson_schedule_item_id: 2001,
          vk_call: {
            vk_join_link: 'https://example.org/calls/demo',
          },
        },
      ],
      scheduleItems: [
        {
          id: 2001,
          lesson_id: 3001,
          lesson_number: 1,
          subject_id: 10,
          subject_name: 'Информатика',
          lesson_name: 'Основы алгоритмизации и работа с данными',
          group_id: 701,
          group_name: 'Группа 101',
          teacher_id: 501,
          room_id: 1,
          lesson_type: 'REMOTE',
          iso_date_time: `${todayIso}T09:00:00`,
          duration: 90,
          homeworks_to_give: [
            {
              id: 6001,
              homework_entry_id: 6001,
              is_ready: false,
              description:
                'Изучить параграф 4 и выполнить задания № 1–5 в рабочей тетради (материалы: https://example.org/materials/lesson-1).',
              attachments: [
                {
                  id: 801,
                  file_name: 'Практическая_работа_1.pdf',
                  url: 'https://example.org/attachments/1',
                },
              ],
            },
          ],
        },
        {
          id: 2002,
          lesson_id: 3002,
          lesson_number: 2,
          subject_id: 11,
          subject_name: 'Математика',
          lesson_name: 'Векторы и координаты в пространстве',
          group_id: 702,
          group_name: 'Группа 101',
          teacher_id: 502,
          room_id: 2,
          lesson_type: 'NORMAL',
          iso_date_time: `${todayIso}T10:45:00`,
          duration: 90,
          homeworks_to_give: [
            {
              id: 6002,
              homework_entry_id: 6002,
              is_ready: true,
              description: 'Повторить формулы и ответить на вопросы 1–8.',
            },
          ],
        },
        {
          id: 2003,
          lesson_id: 3003,
          lesson_number: 3,
          subject_id: 12,
          subject_name: 'Физика',
          lesson_name: 'Законы постоянного тока — тестирование',
          group_id: 703,
          group_name: 'Группа 101',
          teacher_id: 503,
          lesson_type: 'ELECTRONIC',
          iso_date_time: `${todayIso}T12:35:00`,
          duration: 80,
        },
      ],
      progressMarks: [
        {
          subject_name: 'Информатика',
          avg_five: '4.67',
          periods: [
            {
              name: '1 семестр',
              start_iso: periodStart,
              end_iso: periodEnd,
              avg_five: '4.67',
              marks: [
                {
                  date: prevDayIso,
                  weight: 1,
                  control_form_name: 'Практическая работа',
                  values: [{ five: 4, hundred: 80, original: '4' }],
                },
                {
                  date: todayIso,
                  weight: 2,
                  control_form_name: 'Практическая работа',
                  values: [{ five: 5, hundred: 95, original: '5' }],
                },
              ],
            },
          ],
        },
        {
          subject_name: 'Математика',
          avg_five: '5.00',
          periods: [
            {
              name: '1 семестр',
              start_iso: periodStart,
              end_iso: periodEnd,
              avg_five: '5.00',
              marks: [
                {
                  date: prevDayIso,
                  weight: 1,
                  control_form_name: 'Устный ответ',
                  values: [{ five: 5, hundred: 95, original: '5' }],
                },
              ],
            },
          ],
        },
      ],
      marks: [
        {
          id: 9001,
          subject_id: 10,
          teacher_id: 501,
          schedule_lesson_id: 3001,
          control_form_id: 1,
          date: prevDayIso,
          weight: 1,
          values: [{ five: 4, hundred: 80, original: '4' }],
        },
        {
          id: 9002,
          subject_id: 10,
          teacher_id: 501,
          schedule_lesson_id: 3001,
          control_form_id: 1,
          date: todayIso,
          weight: 2,
          values: [{ five: 5, hundred: 95, original: '5' }],
        },
        {
          id: 9003,
          subject_id: 11,
          teacher_id: 502,
          schedule_lesson_id: 3002,
          control_form_id: 2,
          date: prevDayIso,
          weight: 1,
          values: [{ five: 5, hundred: 95, original: '5' }],
        },
      ],
    },
  };
}
