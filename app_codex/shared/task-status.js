import { agenda, attendanceAnswer, persons } from './schedule.js';
import { validDate } from './records.js';

export const isReplyTask = title => /\b(?:rsvp|reply|respond|answer|svara|osa)\b/iu.test(title || '');

// Task history is computed from the current schedule. Moving a deadline or undoing
// an attendance decision can make the original task actionable again.
export function taskHistoryFor(schedule, local, person = 'all') {
  const byId = new Map(), byReplyUrl = new Map();
  for (const event of schedule.events || []) {
    byId.set(event.id, event);
    if (event.rsvpUrl) byReplyUrl.set(event.rsvpUrl, byReplyUrl.has(event.rsvpUrl) ? null : event);
  }
  const occurrences = new Map();
  function linkedEvent(id) {
    if (byId.has(id)) return byId.get(id);
    const date = /^[rs]:.+:(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
    if (!date || !validDate(date)) return;
    if (!occurrences.has(date)) occurrences.set(date, new Map(agenda(schedule,date,date).map(row => [row.occurrenceId,row])));
    return occurrences.get(date).get(id);
  }
  const day = local.slice(0,10);
  return task => {
    if (task.done) return 'Completed';
    const reply = isReplyTask(task.title);
    const event = task.eventId ? linkedEvent(task.eventId) : reply && byReplyUrl.get(task.url);
    if (event) {
      if (event.registrationOpens && !event.rsvpBy && task.eventId === event.id &&
          task.due === event.registrationOpens && task.title === 'Reply · ' + event.title) return 'Registration opening';
      if (event.status === 'cancelled') return 'Event cancelled';
      if (event.status === 'skipped') return 'Event skipped';
      if (event.status === 'declined') return 'Not going';
      const recipients = persons(task).length ? persons(task) : persons(event);
      const relevant = person !== 'all' && recipients.includes(person) ? [person] : recipients;
      const answers = (relevant.length ? relevant : ['both']).map(id => attendanceAnswer(event,id));
      if (answers.every(answer => answer === 'not')) return 'Not going';
      if (reply && answers.every(answer => answer === 'going' || answer === 'not')) return 'Attendance decided';
      const finish = event.end || event.start?.slice(0,10);
      if (finish && (reply || !task.due) && (finish.length === 10 ? finish < day : finish.slice(0,16) <= local))
        return 'Event ended';
    }
    if (task.due && (task.due.length === 10 ? task.due < day : task.due.slice(0,16) < local))
      return 'Deadline passed';
    return '';
  };
}
