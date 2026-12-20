export interface GenerationLease {
  release(): void;
}

export interface GenerationLock {
  tryAcquire(courseId: string): GenerationLease | null;
}

export class InMemoryGenerationLock implements GenerationLock {
  private readonly activeCourses = new Set<string>();

  tryAcquire(courseId: string): GenerationLease | null {
    if (this.activeCourses.has(courseId)) return null;

    this.activeCourses.add(courseId);
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        this.activeCourses.delete(courseId);
      },
    };
  }
}
