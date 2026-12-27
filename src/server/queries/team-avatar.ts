import { photoSrcByPersonId } from "@/lib/workforce/employee-photo";
import { photoSrcByEmployee } from "@/server/queries/employee-photos";

type TeamPhotoPerson = { id?: string; userId?: string; candidateId?: string; email?: string };

/** Profile photos for team-chat members, keyed by employee id and login user id. */
export async function teamPhotoSrcByPerson(employees: readonly TeamPhotoPerson[]): Promise<Record<string, string>> {
  const identities = employees.flatMap((employee) =>
    employee.id ? [{ id: employee.id, candidateId: employee.candidateId, userId: employee.userId, email: employee.email }] : [],
  );
  return photoSrcByPersonId(identities, await photoSrcByEmployee(identities));
}

/** Profile photo for a team-chat member, when their linked profile has one. */
export async function teamSenderAvatar(senderId: string, employees: readonly TeamPhotoPerson[]): Promise<string | undefined> {
  return (await teamPhotoSrcByPerson(employees))[senderId];
}
