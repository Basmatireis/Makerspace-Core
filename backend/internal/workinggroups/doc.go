// Package workinggroups holds the working groups of the makerspace: teams of members, each with at most one lead, that look
// after machines and free-text places. A group may start without a lead or members. Leading a group is data scope, not
// a permission: the lead of a group edits its description, chat link, members, machines and places, while naming a
// group, choosing its lead and deleting it need working_groups.manage. Holders of working_groups.manage act as the lead
// of every group, including its purchases, projects and budget figures.
package workinggroups
