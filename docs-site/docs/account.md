# Account and team

## Signing in

You can sign in with a code we email you, with a password, or either. There is nothing to choose up front.

## Set or change your password

Open **Account**, then **Security**.

- **No password yet?** Type a new one twice. It needs at least 8 characters.
- **Changing it?** Type the current one too. Every other browser that is signed in to your account is signed out.
- **Forgot it?** Sign out, choose "Email me a magic link instead", and sign in with the email. For the next 15 minutes you can set a new password without the old one.

## Delete your account

Open **Account**, then **Security**, and type your email address under **Delete account**. It happens at once and can't be undone.

| Deleted | Not deleted |
|---|---|
| Your account and your password | Teams you were in, with their services |
| Your personal workspace with its services, keys and everything we found there | API keys you made for a team. They keep working, so the team's data doesn't stop. A member or admin can replace them or switch them off |

We refuse in two cases, and say so:

- You are the only owner of a team. Make someone else an owner first, or delete the team under **Account**, **Organizations**, **Settings**.
- You have a paid plan. Cancel it on the **Billing** page first.

Our backups lose your data within about 30 days. A message you sent through the contact form isn't part of your account: ask us [there](https://apiglimpse.com/contact) and we delete it.

## Teams

A new account has a personal workspace. To work with others, make a team: **Account**, **Organizations**, **Add organization**. Then invite people by email under **Team**. An invite works for 7 days and only for that address.

After signing in you land where your services are running. The menu at the top left switches between your workspace and your teams.

## What each role may do

| | Viewer | Member | Admin | Owner |
|---|---|---|---|---|
| See endpoints, findings and the traffic map | yes | yes | yes | yes |
| Download the OpenAPI file | yes | yes | yes | yes |
| Accept a finding or reopen it | | yes | yes | yes |
| Create, rename and delete projects and services | | yes | yes | yes |
| Create and revoke API keys | | yes | yes | yes |
| Switch their own alert emails on and off | yes | yes | yes | yes |
| Set up alerts to Slack, add people from the team to the emails | | yes | yes | yes |
| Set a webhook address, upload the architecture the map is compared with | | yes | yes | yes |
| Invite people, change roles, remove people | | | yes | yes |
| Rename the team, make your own roles | | | yes | yes |
| Make someone an admin or owner, delete the team | | | | yes |

- An admin can't change or remove another admin or an owner.
- A team always keeps at least one owner.
- **Your own roles:** under **Team**, **Roles**, tick exactly what someone may do. Nobody can give away more than they may do themselves.

## When someone leaves

Under **Team**, choose **Remove**. Their access ends at once, and so do their alert emails and the invites they sent that nobody has used yet. An old invite link doesn't let them back in.

**The API keys they made keep working**, so no app stops sending. You see them before you remove the person, with the service and when each was last used. Afterwards they are on the same page under **Keys made by people who left**, until you decide:

- **Replace:** you get a new key. Set it where the app runs, restart the app, then switch the old key off. Until then both work.
- **Switch off:** an app that still has the key can't send us anything from about a minute later, and we find no new problems in it. The app itself keeps working.

A key can only send data. Nobody can read anything of your team with it. You need the permission to manage keys; members, admins and owners have it. The list also has keys of people who left by themselves or deleted their account.
