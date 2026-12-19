import { describe, expect, it } from 'vitest';
import { roleKey, titleKey } from '../src/core/titles';

describe('titleKey', () => {
  it('ignores case, punctuation, accents and spacing', () => {
    expect(titleKey('Applied AI Architect, Industries ')).toBe(titleKey('applied ai architect,  industries'));
    expect(titleKey('Ingénieur Logiciel')).toBe(titleKey('Ingenieur logiciel'));
    expect(titleKey('Research & Development Lead')).toBe(titleKey('Research and Development Lead'));
  });

  it('expands common abbreviations', () => {
    expect(titleKey('Sr. Software Engineer')).toBe(titleKey('Senior Software Engineer'));
    expect(titleKey('Jr Data Analyst')).toBe(titleKey('Junior Data Analyst'));
    expect(titleKey('Full-Stack Engineer')).toBe(titleKey('Fullstack Engineer'));
    expect(titleKey('Front End Engineer')).toBe(titleKey('Frontend Engineer'));
    expect(titleKey('Senior SWE')).toBe(titleKey('Senior Software Engineer'));
  });

  it('drops location and work-mode qualifiers', () => {
    const base = titleKey('Senior Software Engineer');
    expect(titleKey('Senior Software Engineer - Remote')).toBe(base);
    expect(titleKey('Senior Software Engineer (Remote, US)')).toBe(base);
    expect(titleKey('Senior Software Engineer | EMEA')).toBe(base);
    expect(titleKey('Senior Software Engineer – Remote US')).toBe(base);
    expect(titleKey('Senior Software Engineer [Hybrid]')).toBe(base);
  });

  it("drops a qualifier that names the posting's own location", () => {
    expect(titleKey('Forward Deployed Software Engineer - Spain', 'Madrid, Spain')).toBe(titleKey('Forward Deployed Software Engineer'));
    expect(titleKey('Account Executive, Dublin', 'Dublin, Ireland')).toBe(titleKey('Account Executive'));
    // The same qualifier is kept when it isn't this posting's location.
    expect(titleKey('Account Executive, Dublin', 'London, UK')).not.toBe(titleKey('Account Executive'));
  });

  it('keeps team and specialization qualifiers', () => {
    expect(titleKey('Account Executive, Enterprise')).not.toBe(titleKey('Account Executive, Mid-Market'));
    expect(titleKey('Applied AI Architect, Industries')).not.toBe(titleKey('Applied AI Architect'));
    expect(titleKey('Customer Activation Manager | Enterprise')).not.toBe(titleKey('Customer Activation Manager'));
    expect(titleKey('Team Lead, Ground Operations (3rd Shift)')).not.toBe(titleKey('Team Lead, Ground Operations (1st Shift)'));
    expect(titleKey('Account Executive - East')).not.toBe(titleKey('Account Executive - West'));
  });

  it('keeps seniority, so levels are not duplicates', () => {
    expect(titleKey('Software Engineer II')).not.toBe(titleKey('Software Engineer III'));
    expect(titleKey('Senior Software Engineer')).not.toBe(titleKey('Staff Software Engineer'));
    expect(titleKey('Software Engineer, Internship')).not.toBe(titleKey('Software Engineer'));
  });

  it('keeps C++, C# and similar', () => {
    expect(titleKey('C++ Engineer')).not.toBe(titleKey('C# Engineer'));
  });
});

describe('roleKey', () => {
  it('removes seniority words and trailing levels', () => {
    const base = roleKey('Software Engineer');
    for (const t of ['Senior Software Engineer', 'Sr. Software Engineer', 'Staff Software Engineer', 'Principal Software Engineer', 'Software Engineer II', 'Software Engineer 3', 'Software Engineer, New Grad', 'Junior Software Engineer', 'Software Engineer L5', 'Lead Software Engineer']) {
      expect(roleKey(t), t).toBe(base);
    }
  });

  it('handles "Senior / Staff" titles from the recorded Linear board', () => {
    expect(roleKey('Senior / Staff Fullstack Engineer')).toBe('fullstack engineer');
    expect(roleKey('Senior / Staff Software Engineer - Motion Planning')).toBe(roleKey('Software Engineer - Motion Planning'));
  });

  it('keeps "lead" when it is the role, not the level', () => {
    expect(roleKey('Tech Lead')).toBe('tech lead');
    expect(roleKey('APAC Tax Lead')).toBe('apac tax lead');
  });

  it('never reduces a title to nothing', () => {
    expect(roleKey('Intern')).toBe('intern');
    expect(roleKey('Senior Staff')).not.toBe('');
  });

  it('does not merge different roles', () => {
    expect(roleKey('Software Engineer')).not.toBe(roleKey('Software Engineering Manager'));
    expect(roleKey('Product Manager')).not.toBe(roleKey('Product Designer'));
  });
});
