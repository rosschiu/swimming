import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import Schedule from './Schedule';
import StudentBookings from './StudentBookings';
import { hkDate, shiftHkDate } from './scheduling';

const t = (en: string) => en;
const venue = { id: 'v1', name: 'Victoria Park Pool', address: '1 Causeway Rd', region: 'hk-island', active: true, version: 1 };
const classType = { id: 't1', name: 'Elementary Freestyle', level: 'Elementary', active: true, version: 1 };
const coach = { id: 'coach1', name: 'Coach Lam', email: 'coach@swim.test', role: 'coach', active: true, version: 1, invitationPending: false };

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => vi.unstubAllGlobals());

it('shows compact coach weekly grid initially, opens session details on click with student profile links and make-up badge', async () => {
  const today = hkDate();
  const tomorrow = shiftHkDate(today, 1);
  const openSession = {
    id: 'c-open', venueId: 'v1', classTypeId: 't1', classTypeVersion: 1, coachId: 'coach1',
    startsAt: `${today}T09:00:00+08:00`, endsAt: `${today}T10:00:00+08:00`,
    capacity: 6, reserved: 2, venueName: 'Victoria Park Pool', region: 'hk-island',
    classTypeName: 'Elementary Freestyle', level: 'Elementary', coachName: 'Coach Lam',
    seriesId: null, version: 1,
    students: [
      { bookingId: 'b1', studentId: 'ben', studentName: 'Ben Lee', isMakeup: false },
      { bookingId: 'b2', studentId: 'amy', studentName: 'Amy Chan', isMakeup: true },
    ],
  };
  const fullSession = {
    ...openSession, id: 'c-full',
    startsAt: `${tomorrow}T10:00:00+08:00`, endsAt: `${tomorrow}T11:00:00+08:00`,
    capacity: 3, reserved: 3, students: [],
  };
  const follow = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());

  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/venues')) return response({ items: [venue] });
    if (path.endsWith('/class-types')) return response({ items: [classType] });
    if (path.endsWith('/classes/c-open/roster')) {
      return response({
        classId: 'c-open',
        capacity: 6,
        attendanceOpensAt: `${today}T08:45:00+08:00`,
        absenceOpensAt: `${today}T10:00:00+08:00`,
        correctionClosesAt: `${shiftHkDate(today, 3)}T10:00:00+08:00`,
        items: [
          { bookingId: 'b1', studentId: 'ben', studentName: 'Ben Lee', level: 'Elementary', status: 'reserved', isMakeup: false },
          { bookingId: 'b2', studentId: 'amy', studentName: 'Amy Chan', level: 'Elementary', status: 'reserved', isMakeup: true },
        ],
      });
    }
    if (path.includes('/classes?')) return response({ items: [openSession, fullSession], closures: [] });
    return response({ items: [] });
  }));

  const user = userEvent.setup();
  render(<Schedule role="coach" csrfToken="csrf" expired={() => false} t={t} follow={follow}/>);

  const openTile = await screen.findByRole('button', { name: new RegExp(`${today} 09:00.*4/6 free.*Make-up`) });
  const fullTile = screen.getByRole('button', { name: new RegExp(`${tomorrow} 10:00.*0/3 free`) });
  expect(fullTile).toHaveClass('sold');
  expect(openTile).toHaveClass('has-makeup');

  // Session details are hidden before clicking a tile.
  expect(screen.queryByRole('link', { name: 'Amy Chan' })).not.toBeInTheDocument();

  await user.click(openTile);
  const dialog = document.querySelector('.coach-week dialog') as HTMLElement;
  expect(within(dialog).getAllByText('4/6 · 4 seats left')[0]).toBeVisible();
  const profileLink = within(dialog).getAllByRole('link', { name: 'Amy Chan' })[0];
  expect(profileLink).toHaveAttribute('href', '/students/amy');
  await user.click(profileLink);
  expect(follow).toHaveBeenCalledWith(expect.anything(), { view: 'students', studentId: 'amy' });
});

it('requires selecting a specific class before marking attendance and supports entering attendance directly from a class dialog', async () => {
  const today = hkDate();
  const tomorrow = shiftHkDate(today, 1);
  const session = {
    id: 'c1', venueId: 'v1', classTypeId: 't1', classTypeVersion: 1, coachId: 'coach1',
    startsAt: `${today}T09:00:00+08:00`, endsAt: `${today}T10:00:00+08:00`,
    capacity: 4, reserved: 3, venueName: 'Victoria Park Pool', region: 'hk-island',
    classTypeName: 'Elementary Freestyle', level: 'Elementary', coachName: 'Coach Lam',
    seriesId: null, version: 1,
    students: [
      { bookingId: 'b1', studentId: 'amy', studentName: 'Amy Chan', isMakeup: false },
      { bookingId: 'b2', studentId: 'ben', studentName: 'Ben Lee', isMakeup: true },
      { bookingId: 'b3', studentId: 'chloe', studentName: 'Chloe Ng', isMakeup: false, attendanceStatus: 'present' },
    ],
  };
  const otherSession = {
    ...session, id: 'c2',
    startsAt: `${tomorrow}T11:00:00+08:00`, endsAt: `${tomorrow}T12:00:00+08:00`,
    classTypeName: 'Intermediate Backstroke',
    students: [{ bookingId: 'b4', studentId: 'dan', studentName: 'Dan Ho', isMakeup: false }],
  };
  const savedWrites: Array<{ path: string; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
    if (options?.method === 'PUT') {
      savedWrites.push({ path, body: JSON.parse(String(options.body)) });
      return response({ status: JSON.parse(String(options.body)).status, markedAt: `${today}T09:05:00+08:00`, creditOutcome: 'consumed', revision: 1 });
    }
    if (path.endsWith('/venues')) return response({ items: [venue] });
    if (path.endsWith('/class-types')) return response({ items: [classType] });
    if (path.endsWith('/classes/c2/roster')) return response({ classId: 'c2', capacity: 4, items: [] });
    if (path.includes('/classes?')) return response({ items: [session, otherSession], closures: [] });
    return response({ items: [] });
  }));

  const user = userEvent.setup();
  render(<Schedule role="coach" csrfToken="csrf" expired={() => false} t={t}/>);

  // First entrance: Schedule -> Attendance requires picking a specific class first.
  await user.click(await screen.findByRole('button', { name: 'Attendance' }));
  const matrix = await screen.findByRole('region', { name: 'Attendance matrix table' });
  expect(within(matrix).queryByRole('button', { name: /Save attendance/ })).not.toBeInTheDocument();
  expect(within(matrix).queryByText('Amy Chan')).not.toBeInTheDocument();

  // Select the first class to execute attendance strictly for that class.
  await user.selectOptions(within(matrix).getByLabelText('Class to mark'), 'c1');
  expect(within(matrix).getByText('✓ Present', { selector: '.matrix-saved-badge' })).toBeVisible();
  expect(within(matrix).queryByText('Dan Ho')).not.toBeInTheDocument();

  // Select Tick for Amy, Cross for Ben, then toggle Ben back to Open and select Ill via dropdown.
  await user.click(within(matrix).getByRole('button', { name: /Tick present Amy Chan/ }));
  await user.click(within(matrix).getByRole('button', { name: /Cross absent Ben Lee/ }));
  expect(within(matrix).getByRole('button', { name: /Save attendance \(2\)/ })).toBeEnabled();

  await user.click(within(matrix).getByRole('button', { name: /Open unmarked Ben Lee/ }));
  expect(within(matrix).getByRole('button', { name: /Save attendance \(1\)/ })).toBeEnabled();

  await user.selectOptions(within(matrix).getByLabelText(/Attendance status for Ben Lee/), 'ill');
  await user.click(within(matrix).getByRole('button', { name: /Save attendance \(2\)/ }));

  expect(await within(matrix).findByText('Saved attendance for 2 booking(s).')).toBeVisible();
  expect(savedWrites).toEqual([
    { path: '/api/v1/classes/c1/roster/b1/attendance', body: { status: 'present' } },
    { path: '/api/v1/classes/c1/roster/b2/attendance', body: { status: 'ill' } },
  ]);

  // Second entrance: Schedule -> Week -> click class -> Take attendance jumps directly to that class.
  await user.click(screen.getByRole('button', { name: 'Week' }));
  const secondTile = await screen.findByRole('button', { name: new RegExp(`${tomorrow} 11:00.*Intermediate Backstroke`) });
  await user.click(secondTile);
  const dialog = document.querySelector('.coach-week dialog') as HTMLElement;
  await user.click(within(dialog).getByRole('button', { name: 'Take attendance' }));
  const attendanceRegion = await screen.findByRole('region', { name: 'Attendance matrix table' });
  expect(within(attendanceRegion).getByLabelText('Class to mark')).toHaveValue('c2');
  expect(within(attendanceRegion).getByText('Dan Ho')).toBeVisible();
});

it('shows student weekly calendar view with click-to-open make-up session classmates', async () => {
  const today = hkDate();
  const booking = {
    id: 'b-amy',
    studentId: 'amy',
    status: 'reserved',
    createdAt: `${today}T00:00:00Z`,
    isMakeup: true,
    makeupSessionStudents: [
      { bookingId: 'b-ben', studentId: 'ben', studentName: 'Ben Lee', isMakeup: false },
      { bookingId: 'b-amy', studentId: 'amy', studentName: 'Amy Chan', isMakeup: true },
    ],
    class: {
      id: 'c-makeup', venueId: 'v1', classTypeId: 't1', classTypeVersion: 1, coachId: 'coach1',
      startsAt: `${today}T16:30:00+08:00`, endsAt: `${today}T17:15:00+08:00`,
      capacity: 4, reserved: 2, venueName: 'Victoria Park Pool', region: 'hk-island',
      classTypeName: 'Elementary Freestyle', level: 'Elementary', coachName: 'Coach Lam',
      seriesId: null, version: 1,
    },
  };

  vi.stubGlobal('fetch', vi.fn(async () => response({ items: [booking] })));
  const user = userEvent.setup();
  render(<StudentBookings
    student={{ id: 'amy', name: 'Amy Chan', level: 'Elementary', version: 1 }}
    role="student"
    csrfToken="csrf"
    expired={() => false}
    t={t}
    onBooked={vi.fn()}
  />);

  const tile = await screen.findByRole('button', { name: new RegExp(`${today} 16:30.*Elementary Freestyle.*Make-up`) });
  expect(tile).toHaveClass('low');
  expect(tile).toHaveClass('has-makeup');

  // Make-up classmates panel stays hidden until clicking the session tile.
  expect(screen.queryByRole('region', { name: 'Make-up session students' })).not.toBeInTheDocument();

  await user.click(tile);
  const makeupPanel = await screen.findByRole('region', { name: 'Make-up session students' });
  expect(within(makeupPanel).getByText('Ben Lee')).toBeVisible();
  expect(within(makeupPanel).getByText('This student')).toBeVisible();
  expect(within(makeupPanel).getByText('2 / 4')).toBeVisible();
});
